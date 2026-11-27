import { useState, type FormEvent } from "react";
import {
  DEFAULT_VOICE_SHORTCUT,
  type VoiceShortcutInput, type VoiceShortcutState,
} from "../../shared/voice-shortcut";
import "./voice-shortcut.css";
import { VoiceShortcutKeys } from "./VoiceShortcutKeys";

export function VoiceShortcutForm({ state, onSave, onOpenGuide }: {
  state: VoiceShortcutState;
  onSave(input: VoiceShortcutInput): Promise<void>;
  onOpenGuide(): void;
}) {
  const [accelerator, setAccelerator] = useState(state.accelerator ?? DEFAULT_VOICE_SHORTCUT);
  const [autoSend, setAutoSend] = useState(state.autoSend);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save(value: string | null) {
    if (saving) return;
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      await onSave({ accelerator: value, autoSend, deviceId: state.deviceId });
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "保存失败，请重试。");
    } finally {
      setSaving(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void save(accelerator);
  }

  return <form className="voice-shortcut-form" onSubmit={submit}>
    <p>按一次开始录音，再按一次结束。快捷键在 NEXUS 运行时可用。</p>
    <VoiceShortcutKeys value={accelerator} disabled={saving} onChange={value => {
      setAccelerator(value); setSaved(false); setError("");
    }} />
    <label className="voice-shortcut-auto-send">
      <input type="checkbox" checked={autoSend} onChange={event => { setAutoSend(event.target.checked); setSaved(false); }} disabled={saving} />
      识别后自动发送
    </label>
    {error ? <p className="form-error" role="alert">{error}</p>
      : state.accelerator && !state.registered ? <p role="status">已保存的快捷键不可用，请重新选择。</p> : null}
    <div className="voice-shortcut-actions">
      {state.accelerator || autoSend !== state.autoSend ? <button type="button" className="plugin-secondary-button" disabled={saving} onClick={() => void save(null)}>
        {state.accelerator ? "停用快捷键" : "仅保存发送选项"}
      </button> : null}
      <button type="submit" className="plugin-primary-button" disabled={saving}>
        {saving ? "保存中…" : "保存快捷键"}
      </button>
      {saved && <span role="status">已保存</span>}
      <button type="button" className="voice-guide-link" disabled={saving} onClick={onOpenGuide}>重看语音引导</button>
    </div>
  </form>;
}
