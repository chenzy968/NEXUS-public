import type { ScheduleEvent, ScheduleEventInput } from "./domain.ts";
import { chinaDate, timetableEventKey, type TimetableCourse, type TimetablePreview } from "./timetable.ts";
import { DEFAULT_COURSE_OPACITY } from "./timetable-appearance.ts";

export const DAY_MS = 86_400_000;
export function dateTime(date: string): number { return Date.parse(`${date}T00:00:00+08:00`); }
export function shiftDate(date: string, days: number): string { return chinaDate(new Date(dateTime(date) + days * DAY_MS)); }
export function mondayOf(date: string): string {
  const value = dateTime(date);
  const day = new Date(value + 8 * 3_600_000).getUTCDay() || 7;
  return chinaDate(new Date(value - (day - 1) * DAY_MS));
}
export function teachingWeek(weekStart: string, semesterStart: string): number {
  return Math.floor((dateTime(weekStart) - dateTime(semesterStart)) / (7 * DAY_MS)) + 1;
}
export interface CalendarItem {
  key: string; date: string; weekday: number; dayIndex: number; start: string; end: string;
  title: string; location: string; teacher: string; color?: string; colorOpacity: number;
  kind: "course" | "event"; pending: boolean; tentative: boolean;
  continuesBefore: boolean; continuesAfter: boolean;
  course?: TimetableCourse; event?: ScheduleEvent;
}
function localClock(value: number): string { return new Date(value + 8 * 3_600_000).toISOString().slice(11, 16); }

/** One calendar projection for persisted events and unsaved Excel previews. */
export function buildCalendarWeek(schedule: ScheduleEvent[], preview: TimetablePreview | null, weekStart: string, showPending = false): CalendarItem[] {
  const courses = new Map(preview?.courses.filter(course => course.id).map(course => [course.id!, course]));
  const previewByKey = new Map(preview?.events.map(event => [timetableEventKey(event), event]));
  const known = new Set(schedule.map(timetableEventKey));
  const entries: { event: ScheduleEventInput; saved?: ScheduleEvent; pending: boolean }[] = schedule.map(event => ({ event, saved: event, pending: false }));
  if (showPending) for (const event of preview?.events ?? []) {
    if (!known.has(timetableEventKey(event))) entries.push({ event, pending: true });
  }
  const weekTime = dateTime(weekStart);
  const result: CalendarItem[] = [];
  for (const { event, saved, pending } of entries) {
    const start = Date.parse(event.startAt), end = Date.parse(event.endAt);
    if (end <= weekTime || start >= weekTime + 7 * DAY_MS) continue;
    const imported = !!event.timetableCourseId || event.notes.startsWith("课表导入 ·");
    const sourceId = event.timetableCourseId ?? (imported ? previewByKey.get(timetableEventKey(event))?.timetableCourseId : undefined);
    let course = sourceId ? courses.get(sourceId) : undefined;
    if (imported && !sourceId && !preview?.events.length) {
      const candidates = preview?.courses.filter(value => value.title === event.title) ?? [];
      if (new Set(candidates.map(value => value.id)).size === 1) course = candidates[0];
    }
    const teacher = imported ? event.notes.match(/(?:^|\n)教师[:：]([^\n]*)/)?.[1] ?? course?.teacher ?? "" : "";
    // The series identity is shared; the editor starts with this occurrence's actual fields.
    if (course) course = { ...course, title: event.title, location: event.location, teacher, color: event.color ?? course.color, colorOpacity: event.colorOpacity ?? course.colorOpacity, lightCourse: event.lightCourse ?? course.lightCourse };
    for (let day = 0; day < 7; day++) {
      const dayTime = weekTime + day * DAY_MS;
      if (start >= dayTime + DAY_MS || end <= dayTime) continue;
      const segmentStart = Math.max(start, dayTime), segmentEnd = Math.min(end, dayTime + DAY_MS);
      const date = shiftDate(weekStart, day);
      result.push({
        key: `${saved?.id ?? timetableEventKey(event)}:${date}`, date, dayIndex: day,
        weekday: new Date(dayTime + 8 * 3_600_000).getUTCDay() || 7,
        start: localClock(segmentStart), end: segmentEnd === dayTime + DAY_MS ? "24:00" : localClock(segmentEnd),
        title: event.title, location: event.location,
        teacher,
        color: event.color ?? course?.color, colorOpacity: event.colorOpacity ?? course?.colorOpacity ?? DEFAULT_COURSE_OPACITY,
        kind: imported || pending ? "course" : "event", pending, tentative: event.tentative ?? false,
        continuesBefore: start < dayTime, continuesAfter: end > dayTime + DAY_MS, course, event: saved
      });
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.key.localeCompare(b.key));
}

export function buildUndatedCourseWeek(courses: TimetableCourse[], week: number, lookAheadDays = 0): CalendarItem[] {
  const result: CalendarItem[] = [];
  for (let index = 0; index < 7; index++) {
    const offset = lookAheadDays + index, weekday = offset % 7 + 1;
    const actualWeek = week + Math.floor(offset / 7);
    for (const [sourceIndex, course] of courses.entries()) if (course.weekday === weekday && course.weeks.includes(actualWeek)) result.push({
      ...course, key: `draft:${course.id ?? course.sourceRow}:${sourceIndex}:${actualWeek}`, date: "", dayIndex: index,
      kind: "course", pending: true, tentative: false, continuesBefore: false, continuesAfter: false, course
    });
  }
  return result;
}
