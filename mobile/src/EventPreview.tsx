import { useId, useLayoutEffect, useRef } from "react";
import { Clock3, MapPin, X } from "lucide-react";
import type { ScheduleEvent } from "../../src/shared/domain";
import { localDate } from "./ui";

const dateLabel = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", weekday: "short" });
const timeLabel = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export function EventPreview({ event, anchor, tapY, onClose }: {
  event: ScheduleEvent; anchor: HTMLButtonElement; tapY: number | null; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const headingId = useId();
  useLayoutEffect(() => {
    const popup = dialog.current;
    const content = panel.current;
    if (!popup || !content) return;
    popup.showModal();
    const viewport = window.visualViewport;
    function position() {
      if (!popup || !content) return;
      const rect = anchor.getBoundingClientRect();
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const offsetX = viewport?.offsetLeft ?? 0;
      const offsetY = viewport?.offsetTop ?? 0;
      const margin = 12;
      const gap = 9;
      const leftEdge = offsetX + margin, rightEdge = offsetX + width - margin;
      const topEdge = offsetY + margin, bottomEdge = offsetY + height - margin;
      const cardX = rect.left + rect.width / 2;
      const cardTop = clamp(rect.top, topEdge, bottomEdge);
      const cardBottom = clamp(rect.bottom, topEdge, bottomEdge);
      const byTouch = tapY !== null && cardBottom - cardTop > height / 3;
      const start = byTouch ? clamp(tapY - 9, cardTop, cardBottom) : cardTop;
      const end = byTouch ? clamp(tapY + 9, cardTop, cardBottom) : cardBottom;
      const popupWidth = Math.min(292, rightEdge - leftEdge);
      popup.style.width = `${popupWidth}px`;
      const naturalHeight = Math.min(content.scrollHeight + 2, 316);
      const above = start - gap - topEdge, below = bottomEdge - end - gap;
      const down = below >= naturalHeight || below >= above;
      const room = down ? below : above;
      const popupHeight = Math.min(naturalHeight, Math.max(room, 118), bottomEdge - topEdge);
      const left = clamp(cardX - popupWidth / 2, leftEdge, rightEdge - popupWidth);
      const top = clamp(down ? end + gap : start - gap - popupHeight, topEdge, bottomEdge - popupHeight);
      popup.style.left = `${left}px`;
      popup.style.top = `${top}px`;
      popup.style.setProperty("--preview-height", `${popupHeight - 2}px`);
      popup.style.setProperty("--preview-arrow", `${clamp(cardX - left, 12, popupWidth - 12)}px`);
      popup.dataset.side = down ? "below" : "above";
    }
    position();
    window.addEventListener("resize", position);
    viewport?.addEventListener("resize", position);
    return () => {
      window.removeEventListener("resize", position);
      viewport?.removeEventListener("resize", position);
      popup.close();
    };
  }, [anchor, tapY, event]);

  const start = new Date(event.startAt), end = new Date(event.endAt);
  const time = `${dateLabel.format(start)} ${timeLabel.format(start)}–${localDate(start) === localDate(end) ? "" : dateLabel.format(end) + " "}${timeLabel.format(end)}`;
  const marks = [event.annotation === "exam" ? "考试" : event.annotation === "focus" ? "重点" : "", event.lightCourse ? "轻松课" : ""].filter(Boolean);
  const notes = event.notes.split("\n").filter((line) => !line.startsWith("课表导入 · ")).join("\n").trim();
  return (
    <dialog ref={dialog} className="event-preview" aria-labelledby={headingId}
      onCancel={(cancel) => { cancel.preventDefault(); onClose(); }}
      onClick={(click) => { if (click.target === click.currentTarget) onClose(); }}>
      <div className="event-preview-panel" ref={panel}>
        <header>
          <h2 id={headingId}>{event.title}</h2>
          <button type="button" className="icon" aria-label="关闭日程预览" onClick={onClose}><X size={16} /></button>
        </header>
        <p className="event-preview-detail"><Clock3 size={14} aria-hidden="true" /><span>{time}</span></p>
        {event.location && <p className="event-preview-detail"><MapPin size={14} aria-hidden="true" /><span>{event.location}</span></p>}
        {!!marks.length && <p className="event-preview-marks">{marks.join(" · ")}</p>}
        {(event.annotationNote || notes) && (
          <p className="event-preview-notes">{[event.annotationNote, notes].filter(Boolean).join("\n")}</p>
        )}
      </div>
    </dialog>
  );
}
