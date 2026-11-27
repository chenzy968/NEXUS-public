import { Check, LoaderCircle, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useVoiceRecorder } from "../plugins/ai/useVoiceRecorder";
import { ShortcutKeys } from "./VoiceShortcutKeys";
import { VoiceMeter } from "./VoiceMeter";

export function VoicePracticeStep({ accelerator, deviceId, request }: {
  accelerator: string | null;
  deviceId?: string;
  request: number;
}) {
  const [text, setText] = useState("");
  const [recognized, setRecognized] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const handled = useRef(request);
  const voice = useVoiceRecorder(value => {
    setText(value);
    setRecognized(current => current + 1);
  }, deviceId);
  const recording = voice.state === "recording";
  const pending = voice.state === "starting" || voice.state === "transcribing";

  function toggle() {
    if (pending) return;
    if (recording) void voice.stop();
    else {
      input.current?.focus({ preventScroll: true });
      void voice.start();
    }
  }

  useEffect(() => {
    if (request === handled.current) return;
    handled.current = request;
    toggle();
  }, [request]);

  return <>
    <div className={`voice-guide-instrument voice-practice${recording ? " is-recording" : ""}`}>
      <div className="voice-practice-toolbar">
        <button type="button" className="voice-practice-button" disabled={pending}
          aria-label={recording ? "结束试说" : "开始试说"} onClick={toggle}>
          {pending ? <LoaderCircle className="is-spinning" size={18} /> : recording ? <Square size={15} /> : <Mic size={18} />}
        </button>
        <div>
          <strong>{recording ? "正在听" : voice.state === "transcribing" ? "正在识别" : voice.state === "starting" ? "正在打开麦克风" : "试说一句"}</strong>
          {accelerator && <ShortcutKeys value={accelerator} />}
        </div>
        <VoiceMeter live={recording} readLevel={voice.readLevel} />
      </div>
      <textarea ref={input} aria-label="试说结果" key={recognized} className={recognized ? "voice-practice-result" : ""} rows={2}
        value={text} placeholder="例如：明天下午提醒我读二十分钟书" onChange={event => setText(event.target.value)} />
      {recognized > 0 && <p className="voice-instrument-status" role="status"><Check size={14} />已转成文字</p>}
    </div>
    {voice.error && <p className="voice-guide-error" role="alert">{voice.error}</p>}
  </>;
}
