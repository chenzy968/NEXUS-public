import test from "node:test";
import assert from "node:assert/strict";
import type { ScheduleEvent } from "../src/shared/domain.ts";
import {
  arrangeCalendarLayers,
  expiredOneTimeEvents,
} from "../src/shared/schedule-layers.ts";
import {
  DEFAULT_PERIODS,
  applyTimetableCourseEdit,
  planTimetableCourseScheduleEdit,
  prepareTimetableImport,
  previewTimetable,
  type TimetableSheet,
} from "../src/shared/timetable.ts";
const event: ScheduleEvent = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "自习",
  startAt: "2026-11-16T01:00:00.000Z",
  endAt: "2026-11-16T02:00:00.000Z",
  location: "",
  notes: "",
  tentative: false,
};
test("expires only explicitly flagged one-offs and always protects courses", () => {
  const events = [
    event,
    { ...event, id: "2", autoDelete: true },
    { ...event, id: "3", autoDelete: true, timetableCourseId: "x" },
    { ...event, id: "4", autoDelete: true, endAt: "2026-12-16T00:00:00.000Z" },
  ];
  assert.deepEqual(
    expiredOneTimeEvents(events, Date.parse("2026-11-17T00:00:00.000Z")).map(
      (value) => value.id,
    ),
    ["2"],
  );
});
test("keeps both the base course and an intentional overlay visible without adding a conflict lane", () => {
  const items = [
    { start: "09:00", end: "10:00", event },
    {
      start: "09:15",
      end: "09:45",
      event: { ...event, layer: "overlay" as const },
    },
  ];
  const layout = arrangeCalendarLayers(items);
  assert.equal(layout.lanes, 1);
  assert.equal(layout.placements.length, 2);
  assert.equal(layout.placements[0].covered, true);
  assert.equal(layout.placements[1].upper, true);
  assert.doesNotThrow(() =>
    prepareTimetableImport(
      [event],
      [{ ...event, id: "other", title: "复习", layer: "overlay" }],
    ),
  );
  assert.throws(() =>
    prepareTimetableImport([event], [{ ...event, id: "other", title: "会议" }]),
  );
});
test("course-wide light-course edits preserve one-day exam annotations and reach future imports", () => {
  const sheet: TimetableSheet = {
    id: "00000000-0000-4000-8000-000000000002",
    name: "课表",
    merges: [],
    rows: [
      ["课程名", "星期", "节次", "周次"],
      ["数学", "周一", "1-2", "1-2周"],
    ],
  };
  const options = {
    semesterStart: "2026-08-31",
    weeks: 20,
    periods: DEFAULT_PERIODS,
  };
  const original = previewTimetable(sheet, options);
  const edited = applyTimetableCourseEdit(
    { fileName: "a.xlsx", sheets: [sheet] },
    {
      sheetId: sheet.id!,
      sourceTitle: "数学",
      changes: { lightCourse: true },
      options,
    },
  );
  const preview = previewTimetable(edited.sheets[0], options);
  assert.ok(preview.events.every((event) => event.lightCourse === true));
  const current = {
    ...original.events[0],
    id: event.id,
    tentative: false,
    annotation: "exam" as const,
    annotationNote: "带计算器",
  };
  const plan = planTimetableCourseScheduleEdit([current], {
    courseId: original.courses[0].id!,
    previousTitle: "数学",
    previousEvents: original.events,
    changes: { lightCourse: true },
    dateReady: true,
  });
  assert.equal(plan.next[0].lightCourse, true);
  assert.equal(plan.next[0].annotation, "exam");
  assert.equal(plan.next[0].annotationNote, "带计算器");
});
