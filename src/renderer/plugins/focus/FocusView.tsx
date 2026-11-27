import { useEffect, useMemo, useState } from "react";
import { Check, Pause, Play, Settings2, Square, Plus } from "lucide-react";
import { FOCUS_PHASE_NAMES, focusTimeLabel, focusToday } from "../../../shared/focus";
import { useFocus } from "../../lib/FocusContext";
import { useNexusData } from "../../lib/NexusDataContext";
import { chinaDate } from "../../../shared/timetable";
import { FocusRing } from "./FocusParts";
import { FocusSettingsPanel } from "./FocusSettingsPanel";
import "./focus.css";

export function FocusView({ onPlaceWidget }: { onPlaceWidget(widgetId: string): boolean }) {
  const { snapshot, remaining, now, command, busy, error } = useFocus();
  const { schedule } = useNexusData();
  const session = snapshot?.session;
  const [task, setTask] = useState(""), [eventId, setEventId] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => { if (session) { setTask(session.title); setEventId(session.eventId ?? ""); } }, [session?.id, session?.title, session?.eventId]);
  const todayKey = Math.floor((now + 8 * 3600_000) / 86400_000);
  const today = useMemo(() => focusToday(snapshot?.history ?? [], now), [snapshot?.history, todayKey]);
  const events = schedule.filter(event => chinaDate(new Date(event.startAt)) === chinaDate(new Date(now))).sort((a, b) => a.startAt.localeCompare(b.startAt));
  const canSetTask = !session || session.phase !== "focus" || session.status === "ready";
  const taskDirty = !!session && (task.trim() !== session.title || (eventId || undefined) !== session.eventId);
  const roundTarget = session?.plan.rounds ?? snapshot?.settings.rounds ?? 4;
  const completed = session?.roundsCompleted ?? 0;
  const roundCount = session?.phase === "longBreak" && completed % roundTarget === 0 ? roundTarget : completed % roundTarget;
  const duration = session?.durationMs ?? (snapshot?.settings.focusMinutes ?? 25) * 60_000;
  async function primary() {
    try {
      if (!session) await command({ type: "start", task: { title: task.trim(), eventId: eventId || undefined } });
      else { if (taskDirty && canSetTask) await command({ type: "setTask", task: { title: task.trim(), eventId: eventId || undefined } }); await command({ type: session.status === "running" ? "pause" : "resume" }); }
    } catch { /* Error is rendered below. */ }
  }
  return <main className="plugin-page focus-page">
    <header className="plugin-page-header"><h1>专注</h1><div className="focus-page-actions"><button className="icon-button" disabled={!snapshot} aria-label="专注设置" onClick={() => setSettingsOpen(true)}><Settings2 size={17} /></button></div></header>
    <div className="focus-workspace">
      <section className={`focus-stage ${session?.status === "running" ? "is-running" : ""}`} aria-label="专注计时">
        <div className="focus-stage-heading"><span>{session ? FOCUS_PHASE_NAMES[session.phase] : "专注"}</span><span>{roundCount} / {roundTarget} 轮</span></div>
        <div className="focus-timer-face"><FocusRing progress={remaining / duration} /><div className="focus-timer-center"><span>{session?.status === "paused" ? "已暂停" : session?.status === "ready" ? "准备好了再开始" : session?.status === "running" ? "进行中" : "准备开始"}</span><strong aria-label="剩余时间">{focusTimeLabel(remaining)}</strong><span>{session?.status === "running" ? `预计 ${new Date(now + remaining).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })} 结束` : `${Math.round(duration / 60_000)} 分钟`}</span></div></div>
        <div className="focus-rounds" aria-label={`本组已完成 ${roundCount} / ${roundTarget} 轮`}>{Array.from({ length: roundTarget }, (_, index) => <span key={index} className={index < roundCount ? "is-complete" : ""} />)}</div>
        <div className="focus-task-editor"><label>这次做什么<input aria-label="专注任务" placeholder="例如：复习高数" maxLength={120} value={task} readOnly={!canSetTask} onChange={event => { setTask(event.target.value); setEventId(""); }} /></label>
          {canSetTask && events.length ? <label className="focus-event-select">或关联今天的日程<select aria-label="关联日程" value={eventId} onChange={event => { const value = events.find(item => item.id === event.target.value); setEventId(value?.id ?? ""); if (value) setTask(value.title.slice(0, 120)); }}><option value="">不关联</option>{events.map(event => <option key={event.id} value={event.id}>{new Date(event.startAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })} · {event.title}</option>)}</select></label> : null}
          {taskDirty && canSetTask && session?.status === "running" ? <button className="plugin-secondary-button" disabled={busy} onClick={() => void command({ type: "setTask", task: { title: task.trim(), eventId: eventId || undefined } }).catch(() => undefined)}>用于下一轮</button> : null}
        </div>
        <div className="focus-main-controls"><button className="focus-primary" disabled={busy || !snapshot} onClick={() => void primary()}>{session?.status === "running" ? <Pause size={17} /> : <Play size={17} />}{!session ? "开始专注" : session.status === "running" ? "暂停" : session.status === "paused" ? "继续" : session.phase === "focus" ? "开始下一轮" : "开始休息"}</button>{session ? <button className="focus-stop" disabled={busy} onClick={() => void command({ type: "stop" }).catch(() => undefined)}><Square size={14} />结束本次</button> : null}</div>
        {session && session.phase !== "focus" ? <button className="focus-skip" disabled={busy} onClick={() => void command({ type: "skipBreak" }).catch(() => undefined)}>跳过休息</button> : <p className="focus-next">{session ? `本轮后${(completed + 1) % roundTarget === 0 ? "长" : "短"}休息 ${(completed + 1) % roundTarget === 0 ? session.plan.longBreakMinutes : session.plan.shortBreakMinutes} 分钟` : `${snapshot?.settings.focusMinutes ?? 25} 分钟专注 · ${snapshot?.settings.shortBreakMinutes ?? 5} 分钟休息`}</p>}
        {session?.pauseReason && session.pauseReason !== "user" ? <p className="focus-hint">{session.pauseReason === "sleep" ? "电脑睡眠时已暂停。" : "上次计时已暂停，离线时间未计入。"}</p> : null}
        {error ? <p className="focus-error" role="alert">{error}</p> : null}
      </section>
      <aside className="focus-sidebar"><section className="focus-summary"><h2>今日记录</h2><div><strong>{Math.floor(today.focusedMs / 60_000)}<small>分钟</small></strong><strong>{today.completed}<small>轮完成</small></strong></div></section>
        <section className="focus-recent"><h2>最近专注</h2>{(snapshot?.history ?? []).slice(0, 6).map(record => <div className="focus-record" key={record.id}><span className={`focus-record-mark ${record.completed ? "is-complete" : ""}`}>{record.completed ? <Check size={12} /> : <Square size={10} />}</span><div><strong title={record.title}>{record.title || "未指定任务"}</strong><span>{new Date(record.endedAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })} · {record.completed ? "已完成" : "提前结束"}</span></div><small>{Math.floor(record.focusedMs / 60_000)} 分</small></div>)}{!snapshot?.history.length ? <p className="focus-hint">完成或结束专注后，记录会保存在这里。</p> : null}</section>
        <button className="focus-add-widget" onClick={() => onPlaceWidget("focus.timer")}><Plus size={15} />添加计时组件到灵动岛</button><p className="focus-hint">专注期间，收起态灵动岛会自动显示计时；结束后恢复原布局。</p>
      </aside>
    </div>
    {settingsOpen && snapshot ? <FocusSettingsPanel onClose={() => setSettingsOpen(false)} /> : null}
  </main>;
}
