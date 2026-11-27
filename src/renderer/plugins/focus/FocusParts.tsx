import { Pause, Play, ArrowUpRight, Timer } from "lucide-react";
import { FOCUS_PHASE_NAMES, focusTimeLabel } from "../../../shared/focus";
import { useFocus } from "../../lib/FocusContext";
import type { WidgetViewProps } from "../../plugin-api";
import { Typography } from "../../components/Typography";
import "./focus.css";

export function FocusRing({ progress, small = false }: { progress: number; small?: boolean }) {
  return <svg className={`focus-ring ${small ? "is-small" : ""}`} viewBox="0 0 200 200" aria-hidden="true"><circle className="focus-ring-track" cx="100" cy="100" r="93" /><circle className="focus-ring-progress" cx="100" cy="100" r="93" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - Math.max(0, Math.min(1, progress))} /></svg>;
}
export function FocusCompact() {
  const { snapshot, remaining, command, busy, error } = useFocus();
  const session = snapshot?.session;
  if (!session) return null;
  return <div className="focus-island" onClick={event => event.stopPropagation()}>
    <div className="focus-island-ring"><FocusRing progress={remaining / session.durationMs} small /><Timer size={12} /></div>
    <button className="focus-island-title" title={session.title || "专注"} onClick={() => void window.nexus?.studio.show("focus")}><strong>{session.title || FOCUS_PHASE_NAMES[session.phase]}</strong><span>{error ? "操作未完成，请打开专注查看" : session.status === "paused" ? "已暂停" : session.status === "ready" ? "准备好了再开始" : FOCUS_PHASE_NAMES[session.phase]}</span></button>
    <strong className="focus-island-time" aria-label="剩余时间">{focusTimeLabel(remaining)}</strong>
    <button className="focus-island-action" aria-label={session.status === "running" ? "暂停专注计时" : "继续专注计时"} disabled={busy} onClick={() => void command({ type: session.status === "running" ? "pause" : "resume" }).catch(() => undefined)}>{session.status === "running" ? <Pause size={14} /> : <Play size={14} />}</button>
  </div>;
}
export function FocusWidget({ editing, surface, typography }: WidgetViewProps) {
  const { snapshot, remaining, command, busy } = useFocus();
  const session = snapshot?.session;
  if (surface === "compact" && session) return <FocusCompact />;
  return <article className={`focus-widget ${surface === "compact" ? "is-compact" : ""}`}>
    <div className="focus-widget-label"><Timer size={14} /><Typography slot="focus.label" typography={typography}>{session ? FOCUS_PHASE_NAMES[session.phase] : "专注"}</Typography></div>
    <Typography className="focus-widget-time" slot="focus.time" typography={typography}>{focusTimeLabel(remaining)}</Typography>
    {surface === "expanded" ? <Typography className="focus-widget-task" slot="focus.task" typography={typography}>{session?.title || "未指定任务"}</Typography> : null}
    <button disabled={editing || busy || !snapshot} onClick={event => { event.stopPropagation(); void command({ type: !session ? "start" : session.status === "running" ? "pause" : "resume" }).catch(() => undefined); }}>{session?.status === "running" ? <Pause size={12} /> : <Play size={12} />}{session?.status === "running" ? "暂停" : session ? "继续" : "开始"}</button>
    {surface === "expanded" ? <button className="focus-widget-open" aria-label="打开专注助手" disabled={editing} onClick={() => void window.nexus?.studio.show("focus")}><ArrowUpRight size={14} /></button> : null}
  </article>;
}
