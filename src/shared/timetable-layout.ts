import type { ClassPeriod } from "./timetable.ts";
interface TimedItem { start: string; end: string }

function minutes(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}
function clock(value: number): string {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

/** Shared time boundaries keep every day aligned, including courses outside bell times. */
export function buildTimetableTimeline(periods: ClassPeriod[], courses: TimedItem[]) {
  const intervals = [...periods, ...courses].map(value => ({ start: minutes(value.start), end: minutes(value.end) }));
  const start = Math.min(...intervals.map(value => value.start));
  const end = Math.max(...intervals.map(value => value.end));
  const boundaries = new Set(intervals.flatMap(value => [value.start, value.end]));
  for (let value = Math.ceil(start / 60) * 60; value < end; value += 60) boundaries.add(value);
  const points = [...boundaries].sort((a, b) => a - b);
  const labels = courses.flatMap(course => [minutes(course.start), minutes(course.end)]);
  const rows = points.slice(0, -1).map((value, index) => ({ start: value, end: points[index + 1], minHeight: (points[index + 1] - value) * .72 }));
  return {
    rows,
    ticks: [...new Set(labels)].sort((a, b) => a - b).map(value => ({ time: clock(value), row: points.indexOf(value) + 1 })),
    // The last row holds the ending time label, outside all course intervals.
    templateRows: `48px ${rows.map(row => `minmax(${row.minHeight}px, auto)`).join(" ")} 22px`,
    rowAt(time: string) { return points.indexOf(minutes(time)) + 1; },
    place(course: TimedItem) {
      return { startRow: points.indexOf(minutes(course.start)) + 1, endRow: points.indexOf(minutes(course.end)) + 1 };
    }
  };
}

/** Preview conflicting courses side by side instead of hiding one under another. */
export function arrangeTimetableDay<T extends TimedItem>(courses: T[]) {
  const sorted = [...courses].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const placements: { course: T; lane: number; lanes: number }[] = [];
  let group: typeof placements = [];
  let ends: string[] = [];
  let groupEnd = "";
  const finish = () => { for (const item of group) item.lanes = ends.length; group = []; ends = []; };
  for (const course of sorted) {
    if (group.length && course.start >= groupEnd) finish();
    let lane = ends.findIndex(end => end <= course.start);
    if (lane < 0) lane = ends.length;
    ends[lane] = course.end;
    groupEnd = group.length ? (course.end > groupEnd ? course.end : groupEnd) : course.end;
    const placement = { course, lane, lanes: 1 };
    placements.push(placement); group.push(placement);
  }
  finish();
  return { placements, lanes: Math.max(1, ...placements.map(item => item.lanes)) };
}
