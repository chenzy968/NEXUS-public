import type { ScheduleEvent } from "./domain.ts";

const MINUTE = 60_000;
const start = (event: ScheduleEvent) => Date.parse(event.startAt);
const end = (event: ScheduleEvent) => Date.parse(event.endAt);
const overlaps = (from: number, to: number, event: ScheduleEvent) => from < end(event) && to > start(event);
const ceilMinute = (time: number) => Math.ceil(time / MINUTE) * MINUTE;
const localTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false,
});

export function reminderTime(iso: string): string {
  return localTime.format(new Date(iso));
}

export function reminderWindowLabel(window: NonNullable<NonNullable<ScheduleEvent["reminder"]>["window"]>): string {
  return `${reminderTime(window.startAt)}–${reminderTime(window.endAt)} · ${window.minutes} 分钟`;
}

export function isMovableReminder(event: ScheduleEvent, now: number): boolean {
  const reminder = event.reminder;
  return !!reminder?.window && !reminder.deliveredAt && Date.parse(reminder.window.endAt) > now && !event.timetableCourseId;
}

function firstFreeSlot(from: number, deadline: number, duration: number, occupied: ScheduleEvent[]) {
  let candidate = from;
  for (const other of occupied) {
    if (end(other) <= candidate) continue;
    if (start(other) >= candidate + duration) break;
    candidate = ceilMinute(end(other));
  }
  return candidate + duration <= deadline ? candidate : null;
}

export function arrangeReminders(events: ScheduleEvent[], now: number) {
  const parentIds = new Set(events.map(event => event.parentEventId));
  const flexible = events.filter(event => isMovableReminder(event, now) && !parentIds.has(event.id));
  const movableIds = new Set(flexible.map(event => event.id));
  const occupied = events.filter(event => !movableIds.has(event.id));
  const needsSlot: ScheduleEvent[] = [];
  const changes = new Map<string, ScheduleEvent>();
  flexible.sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));

  // Keep compatible placements first, so an unrelated edit does not shift a reminder.
  for (const event of flexible) {
    const window = event.reminder!.window!;
    if (!event.reminder?.waiting && end(event) > now &&
      start(event) >= Date.parse(window.startAt) && end(event) <= Date.parse(window.endAt) &&
      end(event) - start(event) === window.minutes * MINUTE &&
      !occupied.some(other => overlaps(start(event), end(event), other))) {
      occupied.push(event);
    } else {
      needsSlot.push(event);
    }
  }
  for (const event of needsSlot) {
    const window = event.reminder!.window!;
    const deadline = Date.parse(window.endAt), duration = window.minutes * MINUTE;
    const earliest = Math.max(ceilMinute(now), Date.parse(window.startAt));
    const sorted = [...occupied].sort((a, b) => start(a) - start(b));
    const preferred = event.reminder?.waiting ? earliest : Math.max(earliest, start(event));
    const candidate = firstFreeSlot(preferred, deadline, duration, sorted) ??
      firstFreeSlot(earliest, preferred === earliest ? deadline : Math.min(deadline, preferred), duration, sorted);
    const waiting = candidate === null;
    const from = candidate ?? deadline - duration;
    const next: ScheduleEvent = {
      ...event,
      startAt: new Date(from).toISOString(),
      endAt: new Date(from + duration).toISOString(),
      reminder: { window, ...(waiting && { waiting: true }) }
    };
    if (!waiting) occupied.push(next);
    if (next.startAt !== event.startAt || next.endAt !== event.endAt ||
      waiting !== !!event.reminder?.waiting) changes.set(event.id, next);
  }
  return { events: events.map(event => changes.get(event.id) ?? event), changes };
}

export function dueReminders(events: ScheduleEvent[], now: number) {
  return events.filter(event => event.reminder && !event.reminder.waiting &&
    !event.reminder.deliveredAt && start(event) <= now && end(event) > now);
}

// Android releases with the existing wire schema still receive the time and human-readable notes.
export function portableScheduleEvent(event: ScheduleEvent): Omit<ScheduleEvent, "reminder"> {
  const { reminder, ...portable } = event;
  // Only the desktop knows whether an undelivered reminder can move again.
  if (reminder?.window && !reminder.deliveredAt && portable.autoDelete) portable.autoDelete = false;
  return portable;
}
