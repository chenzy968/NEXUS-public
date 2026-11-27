import { useEffect, useState } from "react";
import { House, MapPin, NotebookPen, PenLine, Settings2 } from "lucide-react";
import type { WidgetViewProps } from "../../plugin-api";
import { Typography } from "../../components/Typography";
import { useNexusData } from "../../lib/NexusDataContext";
import type { ScheduleEvent } from "../../../shared/domain";

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  return now;
}

function formatTime(date: Date): string {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date);
}

function formatDate(date: Date): string {
  const calendar = new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric"
  }).format(date);
  const weekday = new Intl.DateTimeFormat("zh-CN", {
    weekday: "short"
  }).format(date);
  return `${calendar} ${weekday}`;
}

export function ClockWidget({ typography }: WidgetViewProps) {
  const now = useNow();
  return (
    <div className="clock-widget clock-widget--compact">
      <Typography
        as="strong"
        slot="clock.time"
        typography={typography}
      >
        {formatTime(now)}
      </Typography>
    </div>
  );
}

export function DateWidget({ surface, typography }: WidgetViewProps) {
  const now = useNow();
  return (
    <div className={`date-widget date-widget--${surface}`}>
      <Typography slot="date.value" typography={typography}>
        {formatDate(now)}
      </Typography>
    </div>
  );
}

export function IslandHeaderWidget({ typography, editing, overlayTarget }: WidgetViewProps) {
  const now = useNow();
  const editLabel = overlayTarget === "taskbar" ? "编辑任务栏布局"
    : overlayTarget === "island" ? "编辑灵动岛布局" : "编辑布局";
  return (
    <div className="island-header-widget">
      <div>
        <Typography
          slot="header.eyebrow"
          typography={typography}
          className="eyebrow"
        >
          {formatDate(now)}
        </Typography>
        <Typography
          as="h2"
          slot="header.title"
          typography={typography}
        >
          今日日程
        </Typography>
      </div>
      <div className="island-header-actions">
        <span className="focus-chip">
          <i />
          <Typography slot="header.focus" typography={typography}>专注</Typography>
        </span>
        <button
          className="header-settings-button"
          type="button"
          aria-label="快速记一条"
          title="快速记一条（Ctrl+Shift+Space）"
          onClick={() => {
            if (!editing) void window.nexus?.overlay.openQuickCapture();
          }}
        >
          <PenLine size={13} />
        </button>
        <button
          className="header-settings-button"
          type="button"
          aria-label={editLabel}
          title={editLabel}
          onClick={() => {
            if (editing) return;
            if (overlayTarget) void window.nexus?.studio.editLayout(overlayTarget);
            else void window.nexus?.studio.show("layout");
          }}
        >
          <Settings2 size={13} />
        </button>
        {overlayTarget === "island" && <button
          className="header-settings-button"
          type="button"
          aria-label="打开主页面"
          title="打开主页面"
          onClick={() => void window.nexus?.studio.show("ai")}
        >
          <House size={14} />
        </button>}
      </div>
    </div>
  );
}

function upcomingEvents(events: ScheduleEvent[], limit = 3): ScheduleEvent[] {
  const now = Date.now();
  return events
    .filter((event) => new Date(event.endAt).getTime() >= now)
    .sort((left, right) => left.startAt.localeCompare(right.startAt))
    .slice(0, limit);
}

function formatEventTime(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(value));
}

function minutesUntil(value: string): number {
  return Math.max(0, Math.round((new Date(value).getTime() - Date.now()) / 60_000));
}

export function NextClassWidget({ surface, typography }: WidgetViewProps) {
  const { schedule } = useNexusData();
  const next = upcomingEvents(schedule, 1)[0] ?? null;

  if (surface === "compact") {
    return (
      <div className="next-class-widget next-class-widget--compact">
        <span className={`status-dot ${next ? "" : "is-idle"}`} />
        <Typography
          as="strong"
          slot="next.compact.title"
          typography={typography}
        >
          {next?.title ?? "暂无日程"}
        </Typography>
        {next ? <Typography slot="next.compact.meta" typography={typography}>
          {minutesUntil(next.startAt)} 分钟
        </Typography> : null}
      </div>
    );
  }

  return (
    <article className="next-class-widget">
      <Typography
        slot="next.expanded.eyebrow"
        typography={typography}
        className="eyebrow"
      >
        {next ? `下次 · ${formatEventTime(next.startAt)}` : "暂无安排"}
      </Typography>
      <Typography
        as="h3"
        slot="next.expanded.title"
        typography={typography}
      >
        {next?.title ?? "今天暂无日程"}
      </Typography>
      <Typography
        as="p"
        slot="next.expanded.body"
        typography={typography}
      >
        {next
          ? [
              next.tentative ? "暂定" : "",
              next.location,
              next.notes
            ]
              .filter(Boolean)
              .join(" · ") || ""
          : "在日程中添加安排。"}
      </Typography>
      <div className="next-class-footer">
        <Typography
          slot="next.expanded.location"
          typography={typography}
        >
          <MapPin size={12} />
          {next?.location || (next ? "未填写地点" : "暂无地点")}
        </Typography>
        {next ? (
          <div className="progress-line">
            <i
              style={{
                width: `${Math.max(
                  6,
                  Math.min(100, 100 - Math.min(100, minutesUntil(next.startAt)))
                )}%`
              }}
            />
          </div>
        ) : null}
      </div>
    </article>
  );
}

function slotForRow(index: number, field: string): string {
  return `agenda.row${index + 1}.${field}`;
}

export function AgendaWidget({ typography }: WidgetViewProps) {
  const { schedule } = useNexusData();
  const events = upcomingEvents(schedule, 3);

  return (
    <article className="agenda-widget">
      <div className="widget-heading">
        <div>
          <Typography
            slot="agenda.eyebrow"
            typography={typography}
            className="eyebrow"
          >
            日程
          </Typography>
          <Typography
            as="h3"
            slot="agenda.title"
            typography={typography}
          >
            {events.length ? "近期日程" : "暂无日程"}
          </Typography>
        </div>
        <Typography
          slot="agenda.count"
          typography={typography}
          className="count-badge"
        >
          {events.length} 项
        </Typography>
      </div>
      <div className="agenda-list">
        {events.length === 0 ? (
          <div className="widget-empty-state">暂无日程</div>
        ) : null}
        {events.map((event, index) => (
          <div className={`agenda-row ${index === 0 ? "is-next" : ""}`} key={event.id}>
            <Typography
              as="time"
              slot={slotForRow(index, "time")}
              typography={typography}
            >
              {formatEventTime(event.startAt)}
            </Typography>
            <div>
              <Typography
                as="strong"
                slot={slotForRow(index, "title")}
                typography={typography}
              >
                {event.title}
              </Typography>
              <Typography
                slot={slotForRow(index, "detail")}
                typography={typography}
              >
                {[
                  event.tentative ? "暂定" : "",
                  event.location,
                  event.notes
                ]
                  .filter(Boolean)
                  .join(" · ") || "无备注"}
              </Typography>
            </div>
          </div>
        ))}
      </div>
    </article>
  );
}

export function QuickNoteShortcutWidget({ typography }: WidgetViewProps) {
  return (
    <div className="placeholder-widget">
      <NotebookPen size={15} />
      <Typography slot="shortcut.label" typography={typography}>
        打开最近笔记
      </Typography>
    </div>
  );
}
