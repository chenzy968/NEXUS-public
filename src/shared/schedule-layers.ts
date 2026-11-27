import type { ScheduleEvent, ScheduleEventInput } from "./domain.ts";
import { arrangeTimetableDay } from "./timetable-layout.ts";

export function expiredOneTimeEvents(
  events: ScheduleEvent[],
  now: number,
): ScheduleEvent[] {
  return events.filter(
    (event) =>
      event.autoDelete === true &&
      !event.timetableCourseId &&
      Date.parse(event.reminder?.deliveredAt ? event.endAt : event.reminder?.window?.endAt ?? event.endAt) <= now,
  );
}
export function intentionalOverlap(
  left: ScheduleEventInput,
  right: ScheduleEventInput,
): boolean {
  return left.layer === "overlay" || right.layer === "overlay";
}
/** Overlays share a base lane but keep a visible strip and their own keyboard targets. */
export function arrangeCalendarLayers<
  T extends { start: string; end: string; event?: ScheduleEvent },
>(items: T[]) {
  const base = items.filter((item) => item.event?.layer !== "overlay");
  const overlays = items.filter((item) => item.event?.layer === "overlay");
  const layout = arrangeTimetableDay(base);
  const upper = arrangeTimetableDay(overlays);
  return {
    lanes: Math.max(layout.lanes, upper.lanes),
    placements: [
      ...layout.placements.map((item) => ({
        ...item,
        upper: false,
        covered: overlays.some(
          (other) =>
            other.start < item.course.end && other.end > item.course.start,
        ),
      })),
      ...upper.placements.map((item) => ({
        ...item,
        upper: true,
        covered: false,
      })),
    ],
  };
}
