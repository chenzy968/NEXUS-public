import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  calendarAxisLabels,
  calendarAxisNodes,
} from "../../src/shared/calendar-display";
import { shiftDate } from "../../src/shared/calendar";
import type { ScheduleEvent } from "../../src/shared/domain";
import "./weekly.css";

const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
const pixelsPerMinute = 1.05;
const padding = 15;
const minuteMs = 60_000;
const clock = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const cardOffset = (minute: number, start: number) => (minute - start) * pixelsPerMinute;

type Segment = { start: number; end: number; event: ScheduleEvent };
type Stack = { start: number; end: number; cards: Segment[] };
export type OpenWeekCard = (event: ScheduleEvent, anchor: HTMLButtonElement, tapY: number | null) => void;

function cardAppearance(event: ScheduleEvent): CSSProperties {
  return {
    "--course-tint": event.color ?? (event.timetableCourseId ? "#596f95" : "#5f7e72"),
    "--course-opacity": `${event.colorOpacity ?? 22}%`,
  } as CSSProperties;
}

function projectDay(date: string, events: readonly ScheduleEvent[]) {
  const start = +new Date(date + "T00:00:00");
  const end = +new Date(shiftDate(date, 1) + "T00:00:00");
  const minuteOf = (timestamp: number) => {
    if (timestamp >= end) return 1440;
    if (timestamp <= start) return 0;
    const local = new Date(timestamp);
    return local.getHours() * 60 + local.getMinutes() + local.getSeconds() * 1000 / minuteMs;
  };
  return events.flatMap<Segment>((event) => {
    const from = Date.parse(event.startAt), to = Date.parse(event.endAt);
    if (from >= end || to <= start || to <= from || event.reminder?.waiting) return [];
    const first = minuteOf(from);
    return [{ event, start: first, end: Math.max(first + 1, minuteOf(to)) }];
  }).sort((a, b) => a.start - b.start);
}

function stackCards(segments: Segment[]) {
  const stacks: Stack[] = [];
  for (const card of segments) {
    const last = stacks.at(-1);
    if (last && card.start < last.end) {
      last.cards.push(card);
      last.end = Math.max(last.end, card.end);
    } else {
      stacks.push({ start: card.start, end: card.end, cards: [card] });
    }
  }
  for (const stack of stacks) {
    stack.cards.sort((a, b) =>
      Number(a.event.layer === "overlay") - Number(b.event.layer === "overlay") ||
      a.start - b.start,
    );
  }
  return stacks;
}

function useHorizontalSwipe(onSwipe: (direction: number) => void, threshold: number, exclude?: string) {
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppress = useRef(false);
  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!event.isPrimary || event.button !== 0) return;
      suppress.current = false;
      pointer.current = exclude && (event.target as Element).closest(exclude)
        ? null
        : { id: event.pointerId, x: event.clientX, y: event.clientY };
      // Touch pointers have implicit capture. Keep buttons as the original click target.
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const start = pointer.current;
      if (!start || start.id !== event.pointerId) return;
      pointer.current = null;
      const dx = event.clientX - start.x, dy = event.clientY - start.y;
      if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy) * 1.25) return;
      suppress.current = true;
      onSwipe(dx < 0 ? 1 : -1);
    },
    onPointerCancel() { pointer.current = null; },
    onClickCapture(event: React.MouseEvent<HTMLElement>) {
      if (!suppress.current || !event.detail) return;
      suppress.current = false;
      event.stopPropagation();
      event.preventDefault();
    },
  };
}

function CardStack({ stack, top, height, open }: {
  stack: Stack; top: number; height: number; open: OpenWeekCard;
}) {
  const [front, setFront] = useState(0);
  const [direction, setDirection] = useState(1);
  const cardButton = useRef<HTMLButtonElement>(null);
  const { cards } = stack, count = cards.length;
  const index = front % count;
  const { event, start, end } = cards[index];
  const back = cards[(index + 1) % count];
  const inset = cardOffset(start, stack.start);
  const cardHeight = Math.max(11, Math.min(height - inset, cardOffset(end, start)));
  const turnover = (step: number) => {
    setDirection(step);
    setFront((previous) => (previous + count + step) % count);
  };
  const swipe = useHorizontalSwipe(turnover, 24, ".week-stack-next");
  const fullTime = `${clock(Math.floor(start))}–${clock(Math.round(end))}`;
  const mark = event.annotation === "exam" ? "考" : event.annotation === "focus" ? "重" : event.lightCourse ? "轻" : "";
  return (
    <div
      className="week-stack"
      data-multi={count > 1 || undefined}
      style={{ top, height, "--deck-direction": direction } as CSSProperties}
      {...(count > 1 ? swipe : {})}
    >
      {count > 1 && <span className="week-card-back" style={{
        top: cardOffset(back.start, stack.start),
        height: cardOffset(back.end, back.start),
        ...cardAppearance(back.event),
      }} />}
      <button
        key={event.id}
        ref={cardButton}
        type="button"
        className="week-card"
        data-wrap={cardHeight >= 43 || undefined}
        aria-haspopup="dialog"
        aria-keyshortcuts={count > 1 ? "ArrowLeft ArrowRight" : undefined}
        aria-label={`${event.title}，${fullTime}${count > 1 ? `，第 ${index + 1} 项，共 ${count} 项` : ""}`}
        style={{
          top: inset,
          height: cardHeight,
          ...cardAppearance(event),
        }}
        onClick={(click) => open(event, click.currentTarget, click.detail ? click.clientY : null)}
        onKeyDown={(keyboard) => {
          if (count < 2 || !["ArrowLeft", "ArrowRight"].includes(keyboard.key)) return;
          keyboard.preventDefault();
          turnover(keyboard.key === "ArrowRight" ? 1 : -1);
          requestAnimationFrame(() => cardButton.current?.focus({ preventScroll: true }));
        }}
      >
        <strong>{event.title}</strong>
        {cardHeight > 27 && <time title={fullTime}>{clock(Math.floor(start))}</time>}
        {cardHeight >= 55 && (event.location || mark) && <small>{[mark, event.location].filter(Boolean).join(" · ")}</small>}
        {count > 1 && <span className="week-stack-index" aria-hidden="true">{index + 1}/{count}</span>}
      </button>
      {count > 1 && (
        <button type="button" className="week-stack-next" aria-label="下一张叠放卡片"
          style={{ top: inset + Math.max(0, cardHeight - 17) }} onClick={() => turnover(1)}>
          下一张
        </button>
      )}
    </div>
  );
}

export function WeekTimetable({ days, today, selected, events, onCard, onDay, onWeek }: {
  days: string[]; today: string; selected: string | null; events: ScheduleEvent[];
  onCard: OpenWeekCard; onDay: (date: string) => void; onWeek: (step: number) => void;
}) {
  const columns = useMemo(() => days.map((date) => projectDay(date, events)), [days, events]);
  const axisIndex = selected ? days.indexOf(selected) : -1;
  const showAxis = axisIndex >= 0;
  const grid = useRef<HTMLDivElement>(null);
  const previousPositions = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const next = new Map<string, number>();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const element of grid.current?.querySelectorAll<HTMLElement | SVGElement>("[data-track]") ?? []) {
      for (const animation of element.getAnimations()) animation.cancel();
      const key = element.dataset.track!, left = element.getBoundingClientRect().left;
      const from = previousPositions.current.get(key);
      next.set(key, left);
      if (!reduced && from !== undefined && Math.abs(from - left) > 1) {
        element.animate([{ transform: `translateX(${from - left}px)` }, { transform: "none" }],
          { duration: 240, easing: "cubic-bezier(.2, .8, .2, 1)" });
      }
    }
    previousPositions.current = next;
  }, [axisIndex, days]);
  const min = Math.min(8 * 60, ...columns.flatMap((column) => column.map(({ start }) => start)));
  const max = Math.max(min + 360, ...columns.flatMap((column) => column.map(({ end }) => end)));
  const height = (max - min) * pixelsPerMinute + padding * 2;
  const y = (minute: number) => padding + (minute - min) * pixelsPerMinute;
  const nodes = calendarAxisNodes((columns[axisIndex] ?? []).map(({ start, end }) => ({
    start: clock(Math.floor(start)), end: clock(Math.round(end)),
  })));
  const labels = calendarAxisLabels(nodes.map(({ time }) => y(toMinutes(time))), height, 13);
  const swipe = useHorizontalSwipe(onWeek, 56, ".week-stack[data-multi], .week-controls");
  return (
    <div className="mobile-week" {...swipe}>
      <div className="week-controls">
        <button type="button" className="icon" aria-label="上一周" onClick={() => onWeek(-1)}><ChevronLeft size={17} /></button>
        <label className="week-range">
          {days[0].slice(5).replace("-", "/")}–{days[6].slice(5).replace("-", "/")}
          <input type="date" aria-label="选择日期" value={selected ?? ""} onChange={(event) => event.target.value && onDay(event.target.value)} />
        </label>
        <button type="button" className="icon" aria-label="下一周" onClick={() => onWeek(1)}><ChevronRight size={17} /></button>
      </div>
      <div className="week-grid" ref={grid} style={{ "--axis-index": axisIndex + 1, "--week-columns": showAxis ? [
        ...Array(axisIndex).fill("minmax(0, 1fr)"), "var(--axis-width)",
        ...Array(7 - axisIndex).fill("minmax(0, 1fr)"),
      ].join(" ") : "repeat(7, minmax(0, 1fr))" } as CSSProperties}>
        {showAxis && <svg className="week-time-axis" data-track="axis" width="100%" height={height} role="img"
          aria-label={`周${weekdays[axisIndex]}的时间刻度`}>
          <line x1="36" x2="36" y1="6" y2={height - 6} />
          {nodes.map((node, index) => {
            const tickY = y(toMinutes(node.time));
            return (
              <g key={node.time}>
                <path d={`M 30 ${labels[index]} L 36 ${tickY}`} />
                <circle cx="36" cy={tickY} r={node.starts ? 2 : 1.3} />
                <text x="28" y={labels[index]} dominantBaseline="central" textAnchor="end">{node.time}</text>
              </g>
            );
          })}
        </svg>}
        {days.map((date, index) => {
          const stacks = stackCards(columns[index]);
          const column = showAxis && index >= axisIndex ? index + 2 : index + 1;
          return (
            <div className="week-day" key={date} data-track={date} style={{ gridColumn: column }} data-selected={date === selected || undefined}>
              <button type="button" className="week-date" aria-label={date} aria-pressed={date === selected}
                data-today={date === today || undefined} onClick={() => onDay(date)}>
                <small>{weekdays[index]}</small>
                <strong>{Number(date.slice(-2))}</strong>
              </button>
              <div className="week-day-lane" style={{ height }}>
                {stacks.map((stack, index) => (
                  <CardStack key={stack.cards.map(({ event }) => event.id).join(":")} stack={stack} top={y(stack.start)}
                    height={Math.max(11, Math.min(
                      Math.max(26, y(stack.end) - y(stack.start)),
                      (stacks[index + 1] ? y(stacks[index + 1].start) : height) - y(stack.start) - 1,
                    ))} open={onCard} />
                ))}
              </div>
            </div>
          );
        })}
        {!columns.some((column) => column.length) && <p className="week-empty">这周没有安排</p>}
      </div>
    </div>
  );
}
