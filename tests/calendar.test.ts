import assert from "node:assert/strict";
import test from "node:test";
import { buildCalendarWeek, buildUndatedCourseWeek, mondayOf, shiftDate, teachingWeek } from "../src/shared/calendar.ts";
import { parseStudioView } from "../src/shared/bridge.ts";
import { DEFAULT_PERIODS, previewTimetable, type TimetableSheet } from "../src/shared/timetable.ts";
import type { ScheduleEvent, ScheduleEventInput } from "../src/shared/domain.ts";

const source: TimetableSheet = { id: "00000000-0000-4000-8000-000000000001", name: "课表", merges: [], rows: [
  ["课程名", "星期", "节次", "周次", "教室", "教师"], ["数学", "周一", "3-4", "3-5周", "A101", "教师甲"]
] };
const preview = previewTimetable(source, { semesterStart: "2026-08-31", weeks: 20, periods: DEFAULT_PERIODS });
function saved(input: ScheduleEventInput, index = 1): ScheduleEvent {
  return { ...input, id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, tentative: false };
}
const meeting = saved({ title: "午间会议", location: "会议室", notes: "", startAt: "2026-09-14T04:00:00.000Z", endAt: "2026-09-14T05:00:00.000Z" });

test("merges courses and ordinary events into one calendar while keeping pending imports explicit", () => {
  const ordinary = buildCalendarWeek([meeting], preview, "2026-09-14");
  assert.equal(ordinary.length, 1);
  assert.equal(ordinary[0].kind, "event");
  const combined = buildCalendarWeek([meeting], preview, "2026-09-14", true);
  assert.equal(combined.length, 2);
  assert.equal(combined[0].kind, "course");
  assert.equal(combined[0].pending, true);
  assert.equal(combined[0].course?.sourceTitle, "数学");
  assert.equal(combined[1].start, "12:00");
  assert.equal(combined[1].event?.id, meeting.id);
  assert.equal(combined[1].pending, false);
});

test("never repeats imported courses, and links exact legacy imports to their editable series", () => {
  const imported = saved(preview.events[0], 2);
  const tagged = buildCalendarWeek([meeting, imported], preview, "2026-09-14", true);
  assert.equal(tagged.length, 2);
  assert.ok(tagged.every(item => !item.pending));
  assert.equal(tagged[0].course?.id, imported.timetableCourseId);
  const legacy = { ...imported, timetableCourseId: undefined, color: undefined, colorOpacity: undefined };
  const restored = buildCalendarWeek([legacy], preview, "2026-09-14", true);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].course?.sourceTitle, "数学");
  assert.equal(restored[0].teacher, "教师甲");
  assert.equal(restored[0].color, preview.courses[0].color);
});

test("splits overnight events at midnight without duplicating saved records or empty end segments", () => {
  const overnight = saved({ title: "跨夜安排", location: "", notes: "", startAt: "2026-09-20T15:00:00.000Z", endAt: "2026-09-20T17:00:00.000Z" });
  const sunday = buildCalendarWeek([overnight], null, "2026-09-14");
  const monday = buildCalendarWeek([overnight], null, "2026-09-21");
  assert.deepEqual(sunday.map(item => [item.date, item.start, item.end, item.continuesAfter]), [["2026-09-20", "23:00", "24:00", true]]);
  assert.deepEqual(monday.map(item => [item.date, item.start, item.end, item.continuesBefore]), [["2026-09-21", "00:00", "01:00", true]]);
  assert.equal(sunday[0].event, monday[0].event);
  const midnightEnd = { ...overnight, endAt: "2026-09-20T16:00:00.000Z" };
  assert.deepEqual(buildCalendarWeek([midnightEnd], null, "2026-09-21"), []);
});

test("opens course editing with the clicked occurrence's room and teacher rather than another rule", () => {
  const multi = previewTimetable({ ...source, rows: [...source.rows, ["数学", "周三", "5-6", "3-5周", "B202", "教师乙"]] }, { semesterStart: "2026-08-31", weeks: 20, periods: DEFAULT_PERIODS });
  const items = buildCalendarWeek(multi.events.map(saved), multi, "2026-09-14");
  assert.equal(items.length, 2);
  assert.deepEqual(items.map(item => [item.course?.location, item.course?.teacher]), [["A101", "教师甲"], ["B202", "教师乙"]]);
  assert.equal(items[0].course?.id, items[1].course?.id);
});

test("isolates weekly ranges and does not treat unrelated same-name events as course edits", () => {
  const manual = { ...meeting, title: "数学", notes: "单独安排" };
  assert.equal(buildCalendarWeek([manual], preview, "2026-09-14")[0].course, undefined);
  assert.deepEqual(buildCalendarWeek([manual], preview, "2026-09-21"), []);
  const original = JSON.stringify(manual);
  buildCalendarWeek([manual], preview, "2026-09-14", true);
  assert.equal(JSON.stringify(manual), original);
});

test("retains undated course previews without inventing calendar dates or saved events", () => {
  const items = buildUndatedCourseWeek(preview.courses, 3);
  assert.equal(items.length, 1);
  assert.equal(items[0].date, "");
  assert.equal(items[0].pending, true);
  assert.equal(items[0].event, undefined);
  assert.deepEqual(buildUndatedCourseWeek(preview.courses, 1), []);
  const legacy = { ...saved(preview.events[0]), timetableCourseId: undefined };
  const undated = { ...preview, events: [] };
  assert.equal(buildCalendarWeek([legacy], undated, "2026-09-14")[0].course?.sourceTitle, "数学");
});

test("calculates week navigation and teaching weeks in Shanghai across year boundaries", () => {
  assert.equal(mondayOf("2026-11-15"), "2026-11-09");
  assert.equal(shiftDate("2026-12-28", 6), "2027-01-03");
  assert.equal(teachingWeek("2026-09-14", "2026-08-31"), 3);
  assert.equal(teachingWeek("2026-08-24", "2026-08-31"), 0);
});

test("redirects old timetable URLs, stored routes and IPC targets to the unified schedule", () => {
  assert.equal(parseStudioView("timetable"), "schedule");
  assert.equal(parseStudioView("schedule"), "schedule");
  assert.equal(parseStudioView("notes"), "notes");
  assert.equal(parseStudioView("unknown"), null);
  assert.equal(parseStudioView(null), null);
});

test("rolling windows load the next week's actual course occurrence without repeating the prior Monday", () => {
  const items = buildCalendarWeek(preview.events.map(saved), preview, "2026-09-16");
  assert.deepEqual(items.map(item => [item.date, item.weekday, item.dayIndex]), [["2026-09-21", 1, 5]]);
  const undated = buildUndatedCourseWeek(preview.courses, 3, 2);
  assert.equal(undated.length, 1);
  assert.equal(undated[0].dayIndex, 5);
  assert.equal(undated[0].weekday, 1);
});
