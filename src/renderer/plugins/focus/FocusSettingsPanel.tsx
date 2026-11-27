import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { useFocus } from "../../lib/FocusContext";

export function FocusSettingsPanel({ onClose }: { onClose(): void }) {
  const { snapshot, saveSettings, busy, error } = useFocus();
  const [draft, setDraft] = useState(snapshot!.settings);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current!.showModal(); return () => dialog.current?.close(); }, []);
  async function save(event: FormEvent) { event.preventDefault(); try { await saveSettings(draft); onClose(); } catch { /* Provider renders the error. */ } }
  return <dialog ref={dialog} className="focus-dialog" aria-labelledby="focus-settings-title" onCancel={event => { event.preventDefault(); onClose(); }}>
    <form onSubmit={save}>
      <header><h2 id="focus-settings-title">专注设置</h2><button type="button" className="icon-button" aria-label="关闭专注设置" onClick={onClose}><X size={17} /></button></header>
      <div className="focus-duration-fields">
        <label>专注（分钟）<input type="number" min={1} max={180} required value={draft.focusMinutes} onChange={event => setDraft({ ...draft, focusMinutes: Number(event.target.value) })} /></label>
        <label>短休息（分钟）<input type="number" min={1} max={30} required value={draft.shortBreakMinutes} onChange={event => setDraft({ ...draft, shortBreakMinutes: Number(event.target.value) })} /></label>
        <label>长休息（分钟）<input type="number" min={1} max={90} required value={draft.longBreakMinutes} onChange={event => setDraft({ ...draft, longBreakMinutes: Number(event.target.value) })} /></label>
        <label>每组轮数<input type="number" min={2} max={8} required value={draft.rounds} onChange={event => setDraft({ ...draft, rounds: Number(event.target.value) })} /></label>
      </div>
      {snapshot?.session ? <p className="focus-hint">时长和轮数在下次新建专注时生效。</p> : null}
      <label className="focus-check"><input type="checkbox" checked={draft.autoStartBreaks} onChange={event => setDraft({ ...draft, autoStartBreaks: event.target.checked })} />自动开始休息</label>
      <label className="focus-check"><input type="checkbox" checked={draft.autoStartFocus} onChange={event => setDraft({ ...draft, autoStartFocus: event.target.checked })} />休息后自动开始下一轮专注</label>
      <label className="focus-check"><input type="checkbox" checked={draft.notifications} onChange={event => setDraft({ ...draft, notifications: event.target.checked })} />到点显示系统通知</label>
      <p className="focus-hint">系统通知是否显示，取决于 Windows 的通知与免打扰设置。</p>
      {error ? <p className="focus-error" role="alert">{error}</p> : null}
      <footer><button type="button" className="plugin-secondary-button" onClick={onClose}>取消</button><button className="plugin-primary-button" disabled={busy}>保存设置</button></footer>
    </form>
  </dialog>;
}
