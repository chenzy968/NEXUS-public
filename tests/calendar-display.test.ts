import assert from "node:assert/strict";
import test from "node:test";
import { mondayOf } from "../src/shared/calendar.ts";
import { calendarAxisIndex, calendarAxisLabels, calendarAxisNodes, calendarDisplay, calendarLookAhead, calendarWindowDays } from "../src/shared/calendar-display.ts";

test("moves the axis immediately before today and allows choosing a different displayed date", () => {
  const dates = calendarWindowDays("2026-11-09", 0).map(day => day.date);
  assert.equal(calendarAxisIndex(dates, "2026-11-11", null), 2);
  assert.equal(calendarAxisIndex(dates, "2026-11-15", null), 6);
  assert.equal(calendarAxisIndex(dates, "2026-11-11", "2026-11-10"), 1);
  assert.equal(calendarAxisIndex(dates, "2026-11-18", null), null);
  assert.equal(calendarAxisIndex(dates, "2026-11-18", "2026-11-18"), null);
  assert.equal(calendarAxisIndex(dates, "2026-11-18", "2026-11-10"), 1);
});

test("Sunday plus two future days replaces the current Monday and Tuesday in a seven-day window", () => {
  const base = mondayOf("2026-11-15");
  assert.equal(base, "2026-11-09");
  const days = calendarWindowDays(base, calendarLookAhead("2026-11-15", 2));
  assert.deepEqual(days.map(day => day.date), ["2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17"]);
  assert.deepEqual(days.map(day => day.weekday), [3, 4, 5, 6, 7, 1, 2]);
  assert.deepEqual(days.filter(day => day.nextWeek).map(day => day.date), ["2026-11-16", "2026-11-17"]);
  assert.equal(calendarAxisIndex(days.map(day => day.date), "2026-11-15", null), 4);
});

test("uses the new calendar week on Monday and Tuesday even with two look-ahead days configured", () => {
  for (const today of ["2026-11-23", "2026-11-24"]) {
    const days = calendarWindowDays(mondayOf(today), calendarLookAhead(today, 2));
    assert.equal(days[0].date, "2026-11-23");
    assert.equal(days[6].date, "2026-11-29");
    assert.ok(days.some(day => day.date === today));
  }
  assert.equal(calendarLookAhead("2026-11-25", 2), 2);
});

test("the optional look-ahead crosses months and years correctly", () => {
  const year = calendarWindowDays("2026-12-28", 2);
  assert.equal(year[0].date, "2026-12-30");
  assert.equal(year[6].date, "2027-01-05");
});

test("marks only real start/end nodes, deduplicating shared endpoints without adding hour or bell marks", () => {
  const nodes = calendarAxisNodes([{ start: "09:20", end: "10:00" }, { start: "10:00", end: "11:35" }, { start: "09:20", end: "09:55" }]);
  assert.deepEqual(nodes, [
    { time: "09:20", starts: 2, ends: 0 }, { time: "09:55", starts: 0, ends: 1 },
    { time: "10:00", starts: 1, ends: 1 }, { time: "11:35", starts: 0, ends: 1 }
  ]);
  assert.deepEqual(calendarAxisNodes([]), []);
});

test("separates nearby vector labels while retaining every true node", () => {
  const points = [2, 9.2, 60];
  const labels = calendarAxisLabels(points, 80);
  assert.equal(labels.length, points.length);
  assert.ok(labels.every(value => value >= 9 && value <= 71));
  assert.ok(labels[1] - labels[0] >= 14 && labels[2] - labels[1] >= 14);
  assert.deepEqual(points, [2, 9.2, 60]);
});

test("preserves older display settings and validates the look-ahead preference", () => {
  assert.deepEqual(calendarDisplay({ truncateTitles: false }), { truncateTitles: false, lookAheadDays: 0 });
  assert.deepEqual(calendarDisplay({ lookAheadDays: 2 }), { truncateTitles: true, lookAheadDays: 2 });
  for (const value of [-1, 7, 1.5, "2", Infinity]) assert.equal(calendarDisplay({ lookAheadDays: value }).lookAheadDays, 0);
});
