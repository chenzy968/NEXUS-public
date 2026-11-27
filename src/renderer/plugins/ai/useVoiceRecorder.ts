import { useCallback, useEffect, useRef, useState } from "react";
import { encodeWav } from "../../../shared/voice";
import { openVoiceInput, voiceInputError } from "../../lib/voiceInput";

interface Recording {
  stream: MediaStream;
  context: AudioContext;
  source: MediaStreamAudioSourceNode;
  processor: ScriptProcessorNode;
  mute: GainNode;
  chunks: Float32Array[];
  samples: number;
  timer: number;
}
function dispose(recording: Recording) {
  clearTimeout(recording.timer);
  recording.processor.onaudioprocess = null;
  recording.processor.disconnect();
  recording.source.disconnect();
  recording.mute.disconnect();
  recording.stream.getTracks().forEach((track) => track.stop());
  void recording.context.close();
}
export function useVoiceRecorder(onText: (text: string) => void, deviceId?: string) {
  const [state, setState] = useState<"idle" | "starting" | "recording" | "transcribing">(
      "idle",
    ),
    [error, setError] = useState("");
  const session = useRef<Recording | null>(null),
    mounted = useRef(true),
    busy = useRef(false),
    generation = useRef(0),
    callback = useRef(onText),
    level = useRef(0);
  callback.current = onText;
  const stop = useCallback(async (discard = false) => {
    const token = discard ? ++generation.current : generation.current;
    level.current = 0;
    const recording = session.current;
    if (!recording) {
      if (discard) {
        busy.current = false;
        if (mounted.current) setState("idle");
      }
      return;
    }
    session.current = null;
    dispose(recording);
    if (discard) {
      busy.current = false;
      if (mounted.current) setState("idle");
      return;
    }
    if (mounted.current) setState("transcribing");
    try {
      if (recording.samples < 1600) throw new Error("录音太短，请再说一次。");
      const pcm = new Float32Array(recording.samples);
      let offset = 0;
      for (const chunk of recording.chunks) {
        pcm.set(chunk, offset);
        offset += chunk.length;
      }
      const result = await window.nexus!.voice.transcribe(encodeWav(pcm));
      if (mounted.current && generation.current === token)
        callback.current(result.text);
    } catch (cause) {
      if (mounted.current && generation.current === token)
        setError(cause instanceof Error ? cause.message : "语音识别失败。");
    } finally {
      if (generation.current === token) {
        busy.current = false;
        if (mounted.current) setState("idle");
      }
    }
  }, []);
  const start = async () => {
    if (busy.current) return;
    busy.current = true;
    setState("starting");
    const token = ++generation.current;
    setError("");
    let stream: MediaStream | undefined, context: AudioContext | undefined;
    try {
      if (!window.nexus?.voice) throw new Error("请在桌面版中录音。");
      const settings = await window.nexus.voice.getSettings();
      if (settings.provider === "openless")
        throw new Error("将光标放在输入框，用 OpenLess 快捷键输入即可。");
      if (settings.enabled === false) throw new Error("语音识别已停用，请在「设置 → API 管理」开启。");
      if (token !== generation.current || !mounted.current) return;
      try {
        stream = await openVoiceInput(deviceId);
      } catch (cause) {
        const missing = cause instanceof DOMException && ["NotFoundError", "OverconstrainedError"].includes(cause.name);
        if (!deviceId || !missing || token !== generation.current) throw cause;
        stream = await openVoiceInput();
      }
      if (!mounted.current || token !== generation.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      context = new AudioContext({ sampleRate: 16000 });
      await context.resume();
      if (!mounted.current || token !== generation.current) {
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
        return;
      }
      if (context.sampleRate !== 16000)
        throw new Error("录音设备不支持 16 kHz，请使用 OpenLess 输入。");
      const source = context.createMediaStreamSource(stream),
        processor = context.createScriptProcessor(1024, 1, 1),
        mute = context.createGain();
      mute.gain.value = 0;
      const recording: Recording = {
        stream,
        context,
        source,
        processor,
        mute,
        chunks: [],
        samples: 0,
        timer: 0,
      };
      processor.onaudioprocess = (event) => {
        const remaining = 16000 * 120 - recording.samples;
        if (remaining <= 0) {
          void stop();
          return;
        }
        const chunk = new Float32Array(
          event.inputBuffer.getChannelData(0).slice(0, remaining),
        );
        recording.chunks.push(chunk);
        recording.samples += chunk.length;
        let energy = 0;
        for (const sample of chunk) energy += sample * sample;
        level.current = Math.sqrt(energy / chunk.length);
      };
      source.connect(processor);
      processor.connect(mute);
      mute.connect(context.destination);
      session.current = recording;
      recording.timer = window.setTimeout(() => void stop(), 120000);
      setState("recording");
    } catch (cause) {
      stream?.getTracks().forEach((track) => track.stop());
      if (context) void context.close();
      if (mounted.current && generation.current === token) {
        busy.current = false;
        setState("idle");
        setError(voiceInputError(cause));
      }
    }
  };
  useEffect(() => {
    mounted.current = true;
    const visibility = () => {
      if (document.hidden) void stop(true);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") void stop(true);
    };
    window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", visibility);
    const unsubscribe = window.nexus?.studio.onHiding(() => void stop(true));
    return () => {
      mounted.current = false;
      generation.current++;
      window.removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", visibility);
      unsubscribe?.();
      const recording = session.current;
      session.current = null;
      if (recording) dispose(recording);
    };
  }, []);
  return { state, error, start, stop, clearError: useCallback(() => setError(""), []), readLevel: useCallback(() => level.current, []) };
}
