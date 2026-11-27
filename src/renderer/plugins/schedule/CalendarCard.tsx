import type { CSSProperties } from "react";
import { Bell, CalendarDays, MapPin, UserRound } from "lucide-react";
import type { CalendarItem } from "../../../shared/calendar";
import { courseCardStyle } from "../../lib/courseAppearance";

export function CalendarCard({ item, onEdit, style }: { item: CalendarItem; onEdit(): void; style?: CSSProperties }) {
  const reminder = item.event?.reminder;
  return <article className={`timetable-course calendar-card ${item.event?.layer === "overlay" ? "is-overlay" : ""} ${item.pending ? "is-pending" : ""} ${item.kind === "event" ? "is-event" : ""}`} style={{ ...courseCardStyle(item.color, item.colorOpacity), ...style }} data-course-id={item.course?.id} data-event-id={item.event?.id} data-start={item.start} data-end={item.end} data-pending={item.pending || undefined} tabIndex={0} aria-haspopup="dialog" aria-label={`${item.title}，${item.start}–${item.end}`} title={`${item.kind === "course" ? "课程" : "日程"} · 右键编辑${item.pending ? " · 待导入" : ""}`} onContextMenu={event => { event.preventDefault(); event.currentTarget.focus({ preventScroll: true }); onEdit(); }} onKeyDown={event => { if (event.key === "Enter" || event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) { event.preventDefault(); onEdit(); } }}>
    <time>{reminder?.waiting ? "待安排" : `${item.continuesBefore ? "↳ " : ""}${item.start}–${item.end}${item.continuesAfter ? " ↗" : ""}`}</time>
    <h3 title={item.title}>{item.title}</h3>
    {item.event?.annotation && item.event.annotation !== "normal" || item.course?.lightCourse || item.event?.lightCourse || item.event?.layer === "overlay" ? <div className="calendar-card-marks">{item.event?.annotation === "exam" ? <b>考试</b> : item.event?.annotation === "focus" ? <b>重点</b> : null}{item.course?.lightCourse || item.event?.lightCourse ? <span>水课</span> : null}{item.event?.layer === "overlay" ? <span>叠加</span> : null}</div> : null}
    {item.event?.annotationNote ? <p className="calendar-annotation-note" title={item.event.annotationNote}>{item.event.annotationNote}</p> : null}
    <p className="timetable-course-details">
      {item.location ? <span title={item.location}><MapPin size={10} /><span>{item.location}</span></span> : item.kind === "event" && !reminder ? <span><CalendarDays size={10} /><span>日程</span></span> : null}
      {reminder && <span><Bell size={10} /><span>{reminder.deliveredAt ? "已提醒" : reminder.window ? "弹性提醒" : "定时提醒"}</span></span>}
      {item.teacher ? <span title={item.teacher}><UserRound size={10} /><span>{item.teacher}</span></span> : null}
      {item.pending || item.tentative ? <small className="calendar-card-label">{item.pending ? "待导入" : "暂定"}</small> : null}
    </p>
  </article>;
}
