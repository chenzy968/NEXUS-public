import { ArrowLeft, ArrowRight, AudioLines, Check, Keyboard, Mic, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_VOICE_SHORTCUT, type VoiceShortcutInput, type VoiceShortcutState } from "../../shared/voice-shortcut";
import { voiceInputError } from "../lib/voiceInput";
import { VoiceShortcutKeys } from "./VoiceShortcutKeys";
import { VoiceMicrophoneStep } from "./VoiceMicrophoneStep";
import { VoicePracticeStep } from "./VoicePracticeStep";
import "./voice-shortcut.css";

const steps = [
  { label: "快捷键", title: "选一个顺手的快捷键", hint: "点一下下方的按键区，直接按出你想用的组合。", icon: Keyboard },
  { label: "麦克风", title: "让麦克风听见你", hint: "点测试，随便说一句。音量条会跟着声音动。", icon: Mic },
  { label: "试说", title: "说一句，看看结果", hint: "用快捷键开始，再按一次结束。文字会留在这个练习框。", icon: AudioLines },
];

export function VoiceShortcutSetup({ state, onSave, onDone, request }: {
  state: VoiceShortcutState;
  onSave(input: VoiceShortcutInput): Promise<void>;
  onDone(): void;
  request: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState(0);
  const [backwards, setBackwards] = useState(false);
  const [accelerator, setAccelerator] = useState(state.accelerator ?? DEFAULT_VOICE_SHORTCUT);
  const [deviceId, setDeviceId] = useState(state.deviceId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = steps[step];
  const Icon = current.icon;

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [step]);

  async function next() {
    if (busy) return;
    if (step === 2) { onDone(); return; }
    setBusy(true);
    setError("");
    try {
      if (step === 0 && (state.accelerator !== accelerator || !state.registered)) {
        await onSave({ accelerator, autoSend: state.autoSend, deviceId: state.deviceId });
      }
      if (step === 1 && deviceId !== state.deviceId) {
        await onSave({ accelerator: state.accelerator, autoSend: state.autoSend, deviceId });
      }
      setBackwards(false);
      setStep(step + 1);
    } catch (cause) {
      setError(voiceInputError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="voice-shortcut-setup" data-voice-guide aria-labelledby="voice-shortcut-title"
      onCancel={event => { event.preventDefault(); if (!busy) onDone(); }}>
      <header className="voice-guide-header">
        <span><AudioLines size={16} />语音引导</span>
        <button type="button" className="icon-button" aria-label="关闭语音引导" disabled={busy} onClick={onDone}><X size={17} /></button>
      </header>
      <ol className="voice-guide-progress" aria-label="引导进度">
        {steps.map((item, index) => <li key={item.label} aria-current={index === step ? "step" : undefined} data-complete={index < step}>
          <i /><span>{index < step && <Check size={12} />}{item.label}</span>
        </li>)}
      </ol>
      <section key={step} data-backwards={backwards} className="voice-guide-step">
        <div className="voice-guide-heading">
          <span className="voice-guide-glyph"><Icon size={24} strokeWidth={1.6} /></span>
          <div>
            <h2 id="voice-shortcut-title" tabIndex={-1} ref={heading}>{current.title}</h2>
            <p>{current.hint}</p>
          </div>
        </div>
        {step === 0 && <VoiceShortcutKeys value={accelerator} disabled={busy} onChange={value => { setAccelerator(value); setError(""); }} />}
        {step === 1 && <VoiceMicrophoneStep deviceId={deviceId} onDeviceChange={setDeviceId} />}
        {step === 2 && <VoicePracticeStep accelerator={state.accelerator} deviceId={deviceId} request={request} />}
        {error && <p className="voice-guide-error" role="alert">{error}</p>}
      </section>
      <footer className="voice-guide-footer">
        {step > 0 && <button type="button" className="voice-guide-link" disabled={busy} onClick={() => {
          setBackwards(true);
          setError("");
          setStep(step - 1);
        }}><ArrowLeft size={15} />上一步</button>}
        <div>
          {step === 0 && <button type="button" className="voice-guide-link" disabled={busy} onClick={onDone}>稍后设置</button>}
          <button type="button" className="plugin-primary-button" disabled={busy} onClick={() => void next()}>
            {busy ? "保存中…" : step === 2 ? "完成" : "继续"}{step === 2 ? <Check size={16} /> : <ArrowRight size={16} />}
          </button>
        </div>
      </footer>
    </dialog>
  );
}
