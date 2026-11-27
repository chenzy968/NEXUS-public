import assert from "node:assert/strict";
import test from "node:test";
import { applyTimetableCourseEdit, DEFAULT_PERIODS, planTimetableCourseScheduleEdit, prepareTimetableImport, previewTimetable, timetableCourseUpdateSchema, type TimetableCourseUpdate, type TimetableWorkbook } from "../src/shared/timetable.ts";
import { COURSE_COLORS, DEFAULT_COURSE_OPACITY, colorLightness, courseAppearance, withColorLightness } from "../src/shared/timetable-appearance.ts";
import type { ScheduleEvent, ScheduleEventInput } from "../src/shared/domain.ts";

const sheetId = "00000000-0000-4000-8000-000000000001";
const options = { semesterStart: "2026-08-31", weeks: 20, periods: DEFAULT_PERIODS };
function workbook(): TimetableWorkbook {
  return { fileName: "课表.xlsx", sheets: [{ id: sheetId, name: "课程", merges: [], rows: [
    ["课程名", "星期", "节次", "周次", "教室", "教师"],
    ["高等数学", "周一", "1-2", "3-5周", "A101", "教师甲"],
    ["高等数学", "周三", "3-4", "3-5周", "B202", "教师乙"],
    ["英语", "周二", "1-2", "3-5周", "C303", "教师丙"]
  ] }] };
}
function input(changes: TimetableCourseUpdate["changes"]): TimetableCourseUpdate {
  return { sheetId, sourceTitle: "高等数学", options, changes };
}
function saved(event: ScheduleEventInput, index: number): ScheduleEvent {
  return { ...event, id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, tentative: false };
}

test("uses distinct light course colors and keeps a course's color across its rules", () => {
  const preview = previewTimetable(workbook().sheets[0], options);
  const math = preview.courses.filter(course => course.sourceTitle === "高等数学");
  assert.equal(math[0].color, math[1].color);
  assert.notEqual(math[0].color, preview.courses[2].color);
  assert.equal(math[0].colorOpacity, DEFAULT_COURSE_OPACITY);
  assert.ok(math.every(course => course.id === `${sheetId}:高等数学`));
  assert.equal(preview.events.length, 9);
});

test("edits all occurrences, retains identity after renaming and merges subsequent edits", () => {
  const before = previewTimetable(workbook().sheets[0], options);
  const updated = applyTimetableCourseEdit(workbook(), input({ title: "数学分析", teacher: "新教师", location: "D404", color: "#2277AA", colorOpacity: 65 }));
  const twice = applyTimetableCourseEdit(updated, input({ colorOpacity: 0 }));
  const preview = previewTimetable(twice.sheets[0], options);
  for (const course of preview.courses.filter(course => course.sourceTitle === "高等数学")) {
    assert.equal(course.title, "数学分析");
    assert.equal(course.teacher, "新教师");
    assert.equal(course.location, "D404");
    assert.equal(course.color, "#2277AA");
    assert.equal(course.colorOpacity, 0);
    assert.equal(course.id, `${sheetId}:高等数学`);
  }
  assert.equal(preview.occurrences, before.occurrences);
  assert.deepEqual(preview.events.map(event => [event.startAt, event.endAt]), before.events.map(event => [event.startAt, event.endAt]));
  assert.deepEqual(preview.courses[2], before.courses[2]);
  assert.equal(workbook().sheets[0].courseEdits, undefined);
});

test("changing only appearance preserves occurrence-specific teachers, rooms and times", () => {
  const before = previewTimetable(workbook().sheets[0], options);
  const book = applyTimetableCourseEdit(workbook(), input({ color: "#151515", colorOpacity: 100 }));
  const preview = previewTimetable(book.sheets[0], options);
  assert.deepEqual(preview.courses.map(course => [course.teacher, course.location, course.start]), before.courses.map(course => [course.teacher, course.location, course.start]));
  const undated = previewTimetable(book.sheets[0], { ...options, semesterStart: "" });
  assert.equal(undated.courses[0].colorOpacity, 100);
  assert.equal(undated.courses[0].color, "#151515");
  assert.deepEqual(undated.events, []);
});

test("synchronizes tagged and exact legacy imports while preserving unrelated events and IDs", () => {
  const before = previewTimetable(workbook().sheets[0], options);
  const math = before.events.filter(event => event.title === "高等数学");
  const legacy = { ...saved(math[1], 2), timetableCourseId: undefined, color: undefined, colorOpacity: undefined };
  const manual = { ...saved(math[0], 3), timetableCourseId: undefined, notes: "手工日程" };
  const another = { ...saved(math[0], 4), timetableCourseId: "other-sheet:高等数学" };
  const oldSemester = { ...legacy, id: saved(math[0], 5).id, startAt: "2025-09-15T00:00:00.000Z", endAt: "2025-09-15T01:40:00.000Z" };
  const tagged = { ...saved(math[0], 1), notes: math[0].notes + "\n带教材" };
  const existing = [tagged, legacy, manual, another, oldSemester];
  const changes = { title: "数学分析", teacher: "教师丁", location: "D404", color: "#123456", colorOpacity: 75 };
  const plan = planTimetableCourseScheduleEdit(existing, { courseId: `${sheetId}:高等数学`, previousEvents: math, previousTitle: "高等数学", changes, dateReady: true });
  assert.equal(plan.updated, 2);
  for (let index = 0; index < 2; index++) {
    assert.equal(plan.next[index].id, existing[index].id);
    assert.equal(plan.next[index].title, "数学分析");
    assert.equal(plan.next[index].startAt, existing[index].startAt);
    assert.equal(plan.next[index].colorOpacity, 75);
    assert.equal(plan.next[index].timetableCourseId, `${sheetId}:高等数学`);
    assert.match(plan.next[index].notes, /教师：教师丁/);
    assert.doesNotMatch(plan.next[index].notes, /教师甲|教师乙/);
  }
  assert.match(plan.next[0].notes, /带教材/);
  assert.deepEqual(plan.next.slice(2), existing.slice(2));
});

test("reimporting an edited course skips existing occurrences", () => {
  const before = previewTimetable(workbook().sheets[0], options);
  const changes = { title: "数学分析", location: "D404", color: "#123456", colorOpacity: 75 };
  const plan = planTimetableCourseScheduleEdit(before.events.map(saved), { courseId: `${sheetId}:高等数学`, previousEvents: before.events, previousTitle: "高等数学", changes, dateReady: true });
  const updated = applyTimetableCourseEdit(workbook(), input(changes));
  const after = previewTimetable(updated.sheets[0], options);
  const reimport = prepareTimetableImport(after.events, plan.next);
  assert.equal(reimport.additions.length, 0);
  assert.equal(reimport.skipped, 9);
});

test("requires a valid date to associate legacy imports and rejects invalid or stale edits", () => {
  const event = previewTimetable(workbook().sheets[0], options).events[0];
  const legacy = { ...saved(event, 1), timetableCourseId: undefined };
  assert.throws(() => planTimetableCourseScheduleEdit([legacy], { courseId: `${sheetId}:高等数学`, previousEvents: [], previousTitle: "高等数学", changes: { title: "数学分析" }, dateReady: false }), /学期日期/);
  assert.equal(timetableCourseUpdateSchema.safeParse(input({ title: " " })).success, false);
  for (const colorOpacity of [-1, 101, Infinity]) assert.equal(timetableCourseUpdateSchema.safeParse(input({ colorOpacity })).success, false);
  assert.equal(timetableCourseUpdateSchema.safeParse(input({ color: "red" })).success, false);
  assert.equal(timetableCourseUpdateSchema.safeParse(input({})).success, false);
  assert.throws(() => applyTimetableCourseEdit(workbook(), { ...input({ title: "数学分析" }), sheetId: "00000000-0000-4000-8000-000000000099" }), /更换/);
});

test("supports full lightness and opacity ranges and keeps text readable on the composed background", () => {
  assert.equal(withColorLightness("#3560C2", 0), "#000000");
  assert.equal(withColorLightness("#3560C2", 100), "#FFFFFF");
  assert.equal(colorLightness(withColorLightness("#3560C2", 25)), 25);
  const lum = (rgb: number[]) => rgb.map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
  for (const color of ["#000000", "#FFFFFF", "#777777", ...COURSE_COLORS.map(preset => preset.color)]) {
    for (const opacity of [0, 10, 25, 50, 75, 100]) {
      const appearance = courseAppearance(color, opacity)!;
      const background = [1, 3, 5].map(index => (parseInt(color.slice(index, index + 2), 16) * opacity / 100 + 255 * (1 - opacity / 100)) / 255);
      const ink = [1, 3, 5].map(index => parseInt(appearance.ink.slice(index, index + 2), 16) / 255);
      const contrast = (Math.max(lum(background), lum(ink)) + .05) / (Math.min(lum(background), lum(ink)) + .05);
      assert.ok(contrast >= 4.5, `${color} at ${opacity}% has contrast ${contrast}`);
    }
  }
  assert.equal(courseAppearance("#3560C2", 0)?.background, "rgba(53, 96, 194, 0)");
});
