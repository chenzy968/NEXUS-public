import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AssistantExecutionMode } from "../../shared/assistant-execution";
import "./settings.css";

export const executionLabels = { confirm: "先确认", direct: "直接执行" } as const;
const choices = [
  { mode: "confirm", detail: "先看要做的操作，确认后执行。" },
  { mode: "direct", detail: "明确的指令直接执行，删除的项目可在回收站恢复。" },
] as const;

interface Props {
  mode: AssistantExecutionMode | null | undefined;
  onSave(mode: AssistantExecutionMode): Promise<void>;
}

export function AssistantExecutionChoices({ mode, onSave }: Props) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function choose(next: AssistantExecutionMode) {
    setSaving(true);
    setError("");
    try { await onSave(next); }
    catch { setError("执行方式未保存，请重试。"); }
    finally { setSaving(false); }
  }
  return <div className="assistant-execution-choices">
    {choices.map(choice => <button key={choice.mode} type="button" className="app-settings-profile"
      aria-pressed={mode === choice.mode} disabled={saving} onClick={() => void choose(choice.mode)}>
      <span>{executionLabels[choice.mode]}<small>{choice.detail}</small></span>
      {mode === choice.mode && <Check size={16} aria-hidden="true" />}
    </button>)}
    {error && <p role="alert" className="form-error">{error}</p>}
  </div>;
}

export function AssistantExecutionSetup(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="app-settings-panel" aria-labelledby="assistant-execution-title" onCancel={event => event.preventDefault()}>
    <header><div className="app-settings-title-row"><h2 id="assistant-execution-title">助手怎么执行指令？</h2></div></header>
    <AssistantExecutionChoices {...props} />
  </dialog>;
}
