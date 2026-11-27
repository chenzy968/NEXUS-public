import { useEffect, useRef, useState } from "react";
import { LoaderCircle, Trash2, X } from "lucide-react";
import { normalizeThemeColor } from "../../../shared/theme";
import { timetableCourseChangesSchema, type TimetableCourse, type TimetableCourseChanges } from "../../../shared/timetable";
import { AppearanceFields } from "./AppearanceFields";
import type { ScheduleEvent } from "../../../shared/domain";
import { OccurrenceFields } from "../schedule/OccurrenceFields";

export function CourseEditor({ course, event, saving, onSave, onClose, onDeleteOccurrence, onOverlay, onEditOccurrence }: {
  course: TimetableCourse; saving: boolean;
  event?: ScheduleEvent;
  onSave(changes: TimetableCourseChanges, occurrence?: ScheduleEvent): Promise<void>; onClose(): void;
  onOverlay?(): void;
  onEditOccurrence?(): void;
  onDeleteOccurrence?(): Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(course.title);
  const [teacher, setTeacher] = useState(course.teacher);
  const [location, setLocation] = useState(course.location);
  const [color, setColor] = useState(course.color ?? "#777777");
  const [opacity, setOpacity] = useState(course.colorOpacity);
  const [lightCourse, setLightCourse] = useState(course.lightCourse ?? false);
  const [annotation, setAnnotation] = useState(event?.annotation ?? "normal");
  const [annotationNote, setAnnotationNote] = useState(event?.annotationNote ?? "");
  const occurrenceChanged = !!event && (annotation !== (event.annotation ?? "normal") || annotationNote !== (event.annotationNote ?? ""));
  const [error, setError] = useState("");
  const validColor = normalizeThemeColor(color);
  const changes: TimetableCourseChanges = {
    ...(title.trim() !== course.title ? { title: title.trim() } : {}),
    ...(teacher.trim() !== course.teacher ? { teacher: teacher.trim() } : {}),
    ...(location.trim() !== course.location ? { location: location.trim() } : {}),
    ...(validColor && validColor !== course.color ? { color: validColor } : {}),
    ...(opacity !== course.colorOpacity ? { colorOpacity: opacity } : {}),
    ...(lightCourse !== (course.lightCourse ?? false) ? { lightCourse } : {})
  };
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  async function remove() {
    if (saving || !onDeleteOccurrence) return;
    try { await onDeleteOccurrence(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "删除失败，请重试。"); }
  }
  async function submit() {
    if (saving || !validColor) return;
    const parsed = Object.keys(changes).length ? timetableCourseChangesSchema.safeParse(changes) : { success: true as const, data: changes };
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setError("");
    try { await onSave(parsed.data, occurrenceChanged ? { ...event!, annotation, annotationNote } : undefined); }
    catch (cause) { setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "保存失败，请重试。"); }
  }
  return <dialog className="course-editor" ref={dialog} aria-labelledby="course-editor-title" onCancel={event => { event.preventDefault(); if (!saving) onClose(); }} onClick={event => {
    if (event.target !== event.currentTarget || saving) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
  }}>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <header><h2 id="course-editor-title">编辑课程</h2><button type="button" className="icon-button" aria-label="关闭课程编辑" disabled={saving} onClick={onClose}><X size={16} /></button></header>
      <p className="course-editor-scope">应用到这门课的所有周次，并同步已导入的日程。</p>
      <fieldset disabled={saving}>
        <label className="course-editor-field"><span>课程名称</span><input autoFocus required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} /></label>
        <div className="course-editor-fields"><label className="course-editor-field"><span>教师</span><input maxLength={160} value={teacher} onChange={event => setTeacher(event.target.value)} /></label><label className="course-editor-field"><span>教室</span><input maxLength={160} value={location} onChange={event => setLocation(event.target.value)} /></label></div>
        <label className="editor-check"><input type="checkbox" checked={lightCourse} onChange={event => setLightCourse(event.target.checked)} />水课 · 标记这门课的所有周次</label>
        <AppearanceFields color={color} opacity={opacity} onColorChange={setColor} onOpacityChange={setOpacity} title={title.trim()} detail={[teacher.trim(), location.trim()].filter(Boolean).join(" · ")} />
        {event ? <section className="course-occurrence-section"><h3>仅本次 · {new Date(event.startAt).toLocaleDateString("zh-CN")}</h3><OccurrenceFields annotation={annotation} note={annotationNote} onChange={(value, note) => { setAnnotation(value ?? "normal"); setAnnotationNote(note); }} />{onEditOccurrence ? <button type="button" className="plugin-secondary-button" onClick={onEditOccurrence}>编辑本次安排</button> : null}{onOverlay ? <button type="button" className="plugin-secondary-button" onClick={onOverlay}>在这节课上添加安排</button> : null}</section> : null}
      </fieldset>
      {error || !validColor ? <p className="form-error" role="alert">{error || "请输入 #RRGGBB 格式的色值"}</p> : null}
      <footer>{onDeleteOccurrence ? <button type="button" className="calendar-delete-button" disabled={saving} onClick={() => void remove()}><Trash2 size={13} />删除本次</button> : null}<button type="button" className="plugin-secondary-button" disabled={saving} onClick={onClose}>取消</button><button type="submit" className="plugin-primary-button" disabled={saving || !validColor || (!Object.keys(changes).length && !occurrenceChanged)}>{saving ? <LoaderCircle className="is-spinning" size={14} /> : null}{saving ? "保存中" : "保存"}</button></footer>
    </form>
  </dialog>;
}
