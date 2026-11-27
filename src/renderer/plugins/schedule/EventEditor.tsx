import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Trash2, X } from "lucide-react";
import type { ScheduleEvent, ScheduleEventInput } from "../../../shared/domain";
import { chinaDate } from "../../../shared/timetable";
import { dateTime } from "../../../shared/calendar";
import { normalizeThemeColor } from "../../../shared/theme";
import { reminderWindowLabel } from "../../../shared/reminders";
import { AppearanceFields } from "../timetable/AppearanceFields";
import { OccurrenceFields } from "./OccurrenceFields";
import { useNexusData } from "../../lib/NexusDataContext";

function localInput(time: number): string { return new Date(time + 8 * 3_600_000).toISOString().slice(0, 16); }
function initialRange(date: string) {
  const start = date === chinaDate(new Date()) ? Math.floor(Date.now() / 3_600_000) * 3_600_000 + 3_600_000 : dateTime(date) + 8 * 3_600_000;
  return { start: localInput(start), end: localInput(start + 3_600_000) };
}
export function EventEditor({ event, initial, date, saving, onSave, onDelete, onClose }: {
  initial?: ScheduleEventInput;
  event: ScheduleEvent | null; date: string; saving: boolean;
  onSave(input: ScheduleEventInput): Promise<void>; onDelete?(): Promise<void>; onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { schedule } = useNexusData();
  const seed = event ?? initial;
  const [range] = useState(() => initialRange(date));
  const [title, setTitle] = useState(seed?.title ?? "");
  const [location, setLocation] = useState(seed?.location ?? "");
  const [notes, setNotes] = useState(seed?.notes ?? "");
  const [start, setStart] = useState(seed ? localInput(Date.parse(seed.startAt)) : range.start);
  const [end, setEnd] = useState(seed ? localInput(Date.parse(seed.endAt)) : range.end);
  const [color, setColor] = useState(seed?.color ?? "#6B7280");
  const [opacity, setOpacity] = useState(seed?.colorOpacity ?? 10);
  const [tentative, setTentative] = useState(seed?.tentative ?? false);
  const [autoDelete, setAutoDelete] = useState(seed?.autoDelete ?? false);
  const [layer, setLayer] = useState(seed?.layer ?? "base");
  const [parentEventId, setParentEventId] = useState(seed?.parentEventId ?? "");
  const [annotation, setAnnotation] = useState(seed?.annotation ?? "normal");
  const [annotationNote, setAnnotationNote] = useState(seed?.annotationNote ?? "");
  const [error, setError] = useState("");
  const validColor = normalizeThemeColor(color);
  const reminder = seed?.reminder;
  const flexible = reminder?.window;
  const timeEdited = !!seed && (start !== localInput(Date.parse(seed.startAt)) || end !== localInput(Date.parse(seed.endAt)));
  useEffect(() => { const node = dialog.current!; node.showModal(); return () => node.close(); }, []);
  async function submit() {
    if (saving || !validColor) return;
    setError("");
    try {
      if (!title.trim()) throw new Error("请输入日程名称。");
      const startAt = new Date(`${start}+08:00`).toISOString(), endAt = new Date(`${end}+08:00`).toISOString();
      if (endAt <= startAt) throw new Error("结束时间必须晚于开始时间。");
      await onSave({ ...seed, title: title.trim(), location: location.trim(), notes: notes.trim(), startAt, endAt, color: validColor, colorOpacity: opacity, tentative, autoDelete, layer, parentEventId: layer === "overlay" && parentEventId ? parentEventId : undefined, annotation, annotationNote });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "保存失败，请重试。"); }
  }
  async function remove() {
    if (saving || !onDelete) return;
    try { await onDelete(); } catch (cause) { setError(cause instanceof Error ? cause.message : "删除失败，请重试。"); }
  }
  return <dialog className="course-editor event-editor" ref={dialog} aria-labelledby="event-editor-title" onCancel={value => { value.preventDefault(); if (!saving) onClose(); }}>
    <form onSubmit={value => { value.preventDefault(); void submit(); }}>
      <header><h2 id="event-editor-title">{event ? "编辑日程" : "新建日程"}</h2><button type="button" className="icon-button" aria-label="关闭日程编辑" disabled={saving} onClick={onClose}><X size={16} /></button></header>
      <fieldset disabled={saving}>
        <label className="course-editor-field"><span>名称</span><input autoFocus required maxLength={160} value={title} onChange={value => setTitle(value.target.value)} /></label>
        <label className="course-editor-field"><span>地点</span><input maxLength={160} value={location} onChange={value => setLocation(value.target.value)} /></label>
        <div className="course-editor-fields"><label className="course-editor-field"><span>开始</span><input required type="datetime-local" value={start} onChange={value => setStart(value.target.value)} /></label><label className="course-editor-field"><span>结束</span><input required type="datetime-local" value={end} onChange={value => setEnd(value.target.value)} /></label></div>
        {flexible && <p className="timetable-field-hint">
          {timeEdited ? "保存后将使用你选择的固定时间。" : `弹性提醒 · ${reminderWindowLabel(flexible)}${reminder.waiting ? " · 待安排" : reminder.deliveredAt ? " · 已提醒" : ""}`}
        </p>}
        <label className="course-editor-field"><span>备注</span><textarea maxLength={4000} rows={2} value={notes} onChange={value => setNotes(value.target.value)} /></label>
        <div className="course-editor-fields"><label className="course-editor-field"><span>日程层</span><select aria-label="日程层" value={layer} onChange={event => setLayer(event.target.value as "base" | "overlay")}><option value="base">基础安排</option><option value="overlay">叠加安排</option></select></label>{layer === "overlay" ? <label className="course-editor-field"><span>关联课程 / 安排</span><select aria-label="关联课程 / 安排" value={parentEventId} onChange={event => setParentEventId(event.target.value)}><option value="">不关联</option>{schedule.filter(value => value.id !== event?.id && value.layer !== "overlay" && Date.parse(value.startAt) <= Date.parse(`${start}+08:00`) && Date.parse(value.endAt) >= Date.parse(`${end}+08:00`)).map(value => <option key={value.id} value={value.id}>{value.title}</option>)}</select></label> : null}</div>
        <OccurrenceFields annotation={annotation} note={annotationNote} onChange={(value, note) => { setAnnotation(value ?? "normal"); setAnnotationNote(note); }} />
        <label className="editor-check"><input type="checkbox" checked={tentative} onChange={event => setTentative(event.target.checked)} />暂定安排</label>
        {!seed?.timetableCourseId ? <label className="editor-check"><input type="checkbox" checked={autoDelete} onChange={event => setAutoDelete(event.target.checked)} />一次性日程，结束后自动删除</label> : null}
        <details className="event-color-settings"><summary>颜色与透明度</summary><AppearanceFields label="日程颜色" color={color} opacity={opacity} onColorChange={setColor} onOpacityChange={setOpacity} title={title.trim()} detail={location.trim()} /></details>
      </fieldset>
      {error || !validColor ? <p className="form-error" role="alert">{error || "请输入 #RRGGBB 格式的色值"}</p> : null}
      <footer>{onDelete ? <button type="button" className="calendar-delete-button" disabled={saving} onClick={() => void remove()}><Trash2 size={13} />删除</button> : null}<button type="button" className="plugin-secondary-button" disabled={saving} onClick={onClose}>取消</button><button type="submit" className="plugin-primary-button" disabled={saving || !validColor}>{saving ? <LoaderCircle className="is-spinning" size={14} /> : null}{saving ? "保存中" : "保存"}</button></footer>
    </form>
  </dialog>;
}
