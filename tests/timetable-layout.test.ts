import assert from "node:assert/strict";
import test from "node:test";
import { arrangeTimetableDay, buildTimetableTimeline } from "../src/shared/timetable-layout.ts";
import { DEFAULT_PERIODS, type TimetableCourse } from "../src/shared/timetable.ts";

function course(start: string, end: string, weekday = 1): TimetableCourse {
  return { start, end, weekday, title: "课程", sourceTitle: "课程", weeks: [3], location: "教室", teacher: "教师", sourceRow: 1, colorOpacity: 10 };
}

test("aligns identical clock times across weekdays and retains the full lunch gap", () => {
  const morning = course("10:10", "11:50");
  const afternoon = course("14:00", "15:40");
  const timeline = buildTimetableTimeline(DEFAULT_PERIODS, [morning, afternoon, { ...morning, weekday: 2 }]);
  assert.deepEqual(timeline.place(morning), timeline.place(course(morning.start, morning.end, 2)));
  assert.ok(timeline.place(morning).startRow > timeline.place(course("08:00", "09:40")).startRow);
  const gap = timeline.rows.slice(timeline.place(morning).endRow - 1, timeline.place(afternoon).startRow - 1);
  assert.equal(gap.reduce((sum, row) => sum + row.end - row.start, 0), 130);
  assert.deepEqual(timeline.ticks.map(tick => tick.time), ["10:10", "11:50", "14:00", "15:40"]);
});

test("positions custom times and courses outside the configured bell-time range", () => {
  const courses = [course("06:30", "07:15"), course("09:13", "09:37"), course("22:00", "22:45")];
  const timeline = buildTimetableTimeline(DEFAULT_PERIODS, courses);
  assert.equal(timeline.ticks[0].time, "06:30");
  assert.equal(timeline.ticks.at(-1)?.time, "22:45");
  for (const value of courses) {
    const placement = timeline.place(value);
    assert.ok(placement.startRow >= 1 && placement.endRow > placement.startRow);
    const rows = timeline.rows.slice(placement.startRow - 1, placement.endRow - 1);
    const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
    assert.equal(rows.reduce((sum, row) => sum + row.end - row.start, 0), minutes(value.end) - minutes(value.start));
  }
  assert.equal(timeline.place(courses[2]).endRow, timeline.rows.length + 1);
});

test("retains a readable axis during empty teaching weeks", () => {
  const timeline = buildTimetableTimeline(DEFAULT_PERIODS, []);
  assert.equal(timeline.rows[0].start, 480);
  assert.equal(timeline.rows.at(-1)?.end, 1265);
  assert.ok(timeline.rows.every(row => row.minHeight > 0));
  assert.deepEqual(timeline.ticks, []);
});

test("displays conflicting courses in separate lanes and reuses lanes for touching intervals", () => {
  const courses = [course("08:00", "10:00"), course("09:00", "11:00"), course("10:00", "12:00"), course("14:00", "15:00")];
  const day = arrangeTimetableDay(courses);
  assert.equal(day.lanes, 2);
  assert.deepEqual(day.placements.map(item => [item.lane, item.lanes]), [[0, 2], [1, 2], [0, 2], [0, 1]]);
  for (let index = 0; index < day.placements.length; index++) for (const other of day.placements.slice(index + 1)) {
    const value = day.placements[index];
    if (value.course.start < other.course.end && other.course.start < value.course.end) assert.notEqual(value.lane, other.lane);
  }
  assert.deepEqual(arrangeTimetableDay([]), { placements: [], lanes: 1 });
});
