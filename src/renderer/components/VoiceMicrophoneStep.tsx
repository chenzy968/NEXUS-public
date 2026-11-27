import { AudioLines, Check, Mic } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { openVoiceInput, voiceInputError } from "../lib/voiceInput";
import { VoiceMeter } from "./VoiceMeter";

interface Monitor {
  context: AudioContext;
  stream: MediaStream;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
}

export function VoiceMicrophoneStep({ deviceId, onDeviceChange }: {
  deviceId?: string;
  onDeviceChange(id?: string): void;
}) {
  const monitor = useRef<Monitor | null>(null);
  const generation = useRef(0);
  const detected = useRef(false);
  const [status, setStatus] = useState<"idle" | "opening" | "live">("idle");
  const [heard, setHeard] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [error, setError] = useState("");

  const release = useCallback(() => {
    generation.current++;
    const session = monitor.current;
    monitor.current = null;
    if (session) {
      session.stream.getTracks().forEach(track => track.stop());
      void session.context.close();
    }
  }, []);

  useEffect(() => {
    function pause() { release(); setStatus("idle"); }
    function visibility() { if (document.hidden) pause(); }
    const off = window.nexus?.studio.onHiding(pause);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      release();
      document.removeEventListener("visibilitychange", visibility);
      off?.();
    };
  }, [release]);

  async function start(id?: string) {
    release();
    const token = generation.current;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    setError("");
    setStatus("opening");
    detected.current = false;
    setHeard(false);
    try {
      stream = await openVoiceInput(id);
      if (token !== generation.current) { stream.getTracks().forEach(track => track.stop()); return; }
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyser);
      monitor.current = { context, stream, analyser, samples: new Float32Array(analyser.fftSize) };
      await context.resume();
      if (token !== generation.current) return;
      setStatus("live");
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (token === generation.current) setDevices(devices.filter(device => device.kind === "audioinput" && device.deviceId && device.deviceId !== "default"));
    } catch (cause) {
      if (token !== generation.current) return;
      if (monitor.current) release();
      else {
        stream?.getTracks().forEach(track => track.stop());
        if (context) void context.close();
      }
      setStatus("idle");
      setError(voiceInputError(cause));
    }
  }

  const readLevel = useCallback(() => {
    const session = monitor.current;
    if (!session) return 0;
    session.analyser.getFloatTimeDomainData(session.samples);
    let energy = 0;
    for (const sample of session.samples) energy += sample * sample;
    const level = Math.sqrt(energy / session.samples.length);
    if (level > 0.026 && !detected.current) {
      detected.current = true;
      setHeard(true);
    }
    return level;
  }, []);

  return <>
    <div className="voice-guide-instrument">
      <VoiceMeter live={status === "live"} readLevel={readLevel} />
      <div className="voice-instrument-status" role="status">
        {heard ? <><Check size={14} />已检测到声音</>
          : status === "live" ? <><AudioLines size={14} />试着说一句话</>
          : status === "opening" ? "正在打开麦克风…" : "麦克风尚未测试"}
      </div>
    </div>
    <div className="voice-mic-actions">
      <select aria-label="选择麦克风" value={deviceId ?? ""} disabled={status === "opening"} onChange={event => {
        const id = event.target.value || undefined;
        onDeviceChange(id);
        if (status === "live") void start(id);
      }}>
        <option value="">系统默认麦克风</option>
        {deviceId && !devices.some(device => device.deviceId === deviceId) && <option value={deviceId}>上次使用的麦克风</option>}
        {devices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `麦克风 ${index + 1}`}</option>)}
      </select>
      <button type="button" className="plugin-secondary-button" disabled={status === "opening"} onClick={() => {
        if (status === "live") { release(); setStatus("idle"); }
        else void start(deviceId);
      }}><Mic size={15} />{status === "live" ? "结束测试" : "测试麦克风"}</button>
    </div>
    {error && <p className="voice-guide-error" role="alert">{error}</p>}
  </>;
}
