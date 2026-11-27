import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { DEFAULT_PERIODS, parseWeeks, parseWeekday, prepareTimetableImport, previewTimetable, timetableOptionsSchema, type TimetableSheet } from "../src/shared/timetable.ts";
import { readTimetableWorkbook } from "../src/shared/timetable-workbook.ts";

const options = { semesterStart: "2026-09-07", weeks: 20, periods: DEFAULT_PERIODS };
function sheet(rows: string[][]): TimetableSheet { return { name: "课表", rows, merges: [] }; }
const headings = ["课程名", "上课周次", "上课星期", "开始节次", "结束节次", "上课教师", "教室名称"];

test("reads the registrar export headers, separate period columns and segmented odd weeks", () => {
  const preview = previewTimetable(sheet([headings, ["示例课程", "3-5周(单),9-17周(单)", "星期一", "第5节", "第6节", "教师甲", "28-A309"]]), options);
  assert.equal(preview.format, "list");
  assert.equal(preview.courses.length, 1);
  assert.deepEqual(preview.courses[0].weeks, [3, 5, 9, 11, 13, 15, 17]);
  assert.equal(preview.courses[0].start, "14:00");
  assert.equal(preview.courses[0].end, "15:40");
  assert.equal(preview.courses[0].location, "28-A309");
  assert.equal(preview.events.length, 7);
  assert.equal(preview.events[0].startAt, "2026-09-21T06:00:00.000Z");
  assert.match(preview.events[0].notes, /教师甲/);
  assert.deepEqual(preview.warnings, []);
});
test("applies parity to each range independently and supports disjoint weeks", () => {
  assert.deepEqual(parseWeeks("1-2周,3-5周(单),8周", 20), [1, 2, 3, 5, 8]);
  assert.deepEqual(parseWeeks("4-8周(双),12-14周(双)", 20), [4, 6, 8, 12, 14]);
  assert.deepEqual(parseWeeks("1～3周，6周", 20), [1, 2, 3, 6]);
  assert.deepEqual(parseWeeks("双周", 6), [2, 4, 6]);
  assert.deepEqual(parseWeeks("", 3), [1, 2, 3]);
  assert.throws(() => parseWeeks("0-5周", 20));
  assert.throws(() => parseWeeks("3-1周", 20));
  assert.throws(() => parseWeeks("暑假周", 20));
});
test("maps the supplied bell times including morning break and evening study", () => {
  const preview = previewTimetable(sheet([headings,
    ["上午课", "1周", "星期三", "第3节", "第4节", "", ""],
    ["晚自习", "1周", "星期四", "第9节", "第11节", "", ""]
  ]), options);
  assert.deepEqual(preview.courses.map(c => [c.start, c.end]), [["10:10", "11:50"], ["18:30", "21:05"]]);
  assert.equal(preview.events[0].startAt, "2026-09-09T02:10:00.000Z");
});
test("reads a matrix course merged vertically without duplicating it", () => {
  const input = sheet([
    ["节次", "星期一", "星期二", "星期三"],
    ["第1节", "示例课程\n1-2周\n教室：A101\n教师：甲", "", ""],
    ["第2节", "", "", ""]
  ]);
  input.merges = [{ startRow: 1, endRow: 2, startColumn: 1, endColumn: 1 }];
  const preview = previewTimetable(input, options);
  assert.equal(preview.format, "grid");
  assert.equal(preview.courses.length, 1);
  assert.equal(preview.courses[0].end, "09:40");
  assert.equal(preview.events.length, 2);
  assert.equal(preview.courses[0].location, "A101");
});
test("supports explicit time columns and reports invalid course rows", () => {
  const preview = previewTimetable(sheet([
    ["课程名称", "星期", "开始时间", "结束时间", "周次"],
    ["课程 A", "周日", "08:00", "09:00", "1周"],
    ["课程 B", "周八", "08:00", "09:00", "1周"],
    ["课程 C", "周一", "10:00", "09:00", "1周"]
  ]), options);
  assert.equal(preview.courses.length, 1);
  assert.equal(preview.courses[0].weekday, 7);
  assert.equal(preview.warnings.length, 2);
  assert.equal(parseWeekday("Friday"), 5);
  assert.equal(parseWeekday("8"), null);
});
test("requires a real Monday and non-overlapping bell times", () => {
  assert.equal(timetableOptionsSchema.safeParse(options).success, true);
  assert.equal(timetableOptionsSchema.safeParse({ ...options, semesterStart: "2026-09-08" }).success, false);
  assert.equal(timetableOptionsSchema.safeParse({ ...options, semesterStart: "2026-02-30" }).success, false);
  assert.equal(timetableOptionsSchema.safeParse({ ...options, periods: [{ start: "08:00", end: "09:00" }, { start: "08:55", end: "09:40" }] }).success, false);
});
test("anchors week three to September 14 when semester week one starts on August 31", () => {
  const preview = previewTimetable(sheet([headings,
    ["课程", "3-5周(单)", "周一", "3", "4", "", "A101"],
    ["周日课程", "3周", "周日", "9", "11", "", "A102"]
  ]), { ...options, semesterStart: "2026-08-31" });
  assert.equal(preview.occurrences, 3);
  assert.deepEqual(preview.events.map(event => event.startAt), [
    "2026-09-14T02:10:00.000Z", "2026-09-20T10:30:00.000Z", "2026-09-28T02:10:00.000Z"
  ]);
  assert.equal(preview.courses.some(course => course.weeks.includes(1)), false);
  assert.equal(preview.courses.some(course => course.weeks.includes(2)), false);
  assert.deepEqual(preview.warnings, []);
});
test("retains course previews while dates are missing, incomplete, impossible or not Mondays", () => {
  const input = sheet([headings, ["课程", "3-6周", "周一", "1", "2", "", "A101"]]);
  const valid = previewTimetable(input, { ...options, semesterStart: "2026-08-31" });
  for (const semesterStart of ["", "2026-08-", "2026-02-30", "2026-08-30", "2026-09-01", "2026-08-310"]) {
    const draft = { ...options, semesterStart };
    const preview = previewTimetable(input, draft);
    assert.deepEqual(preview.courses, valid.courses, semesterStart);
    assert.equal(preview.occurrences, 4, semesterStart);
    assert.deepEqual(preview.events, [], "invalid dates must never produce importable events");
    assert.equal(timetableOptionsSchema.safeParse(draft).success, false);
  }
  assert.throws(() => previewTimetable(input, { ...options, semesterStart: "", periods: [{ start: "10:00", end: "09:00" }] }));
});
test("counts unique occurrences consistently before and after choosing the semester date", () => {
  const row = ["课程", "3-6周", "周一", "1", "2", "", "A101"];
  const input = sheet([headings, row, row]);
  const undated = previewTimetable(input, { ...options, semesterStart: "" });
  const dated = previewTimetable(input, { ...options, semesterStart: "2026-08-31" });
  assert.equal(undated.occurrences, 4);
  assert.equal(undated.occurrences, dated.events.length);
  assert.deepEqual(undated.events, []);
});
test("deduplicates repeated imports without overwriting existing events", () => {
  const preview = previewTimetable(sheet([headings, ["课程", "1周", "周一", "1", "2", "", "A101"]]), options);
  const existing = { ...preview.events[0], id: "00000000-0000-4000-8000-000000000001", tentative: false };
  const plan = prepareTimetableImport([...preview.events, ...preview.events], [existing]);
  assert.equal(plan.additions.length, 0);
  assert.equal(plan.skipped, 2);
  assert.equal(existing.title, "课程");
});
test("rejects both internal conflicts and conflicts with existing schedule before a write", () => {
  const preview = previewTimetable(sheet([headings, ["课程 A", "1周", "周一", "1", "2", "", "A101"], ["课程 B", "1周", "周一", "2", "3", "", "A102"]]), options);
  assert.throws(() => prepareTimetableImport(preview.events, []), /时间重叠/);
  const existing = { ...preview.events[0], title: "会议", id: "00000000-0000-4000-8000-000000000001", tentative: false };
  assert.throws(() => prepareTimetableImport([preview.events[0]], [existing]), /会议/);
});
test("reads XLSX and XLS workbook bytes and retains merge metadata", () => {
  for (const bookType of ["xlsx", "xls"] as const) {
    const workbook = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([headings, ["课程", "1周", "周一", "1", "2", "", "A101"]]);
    ws["!merges"] = [{ s: { r: 3, c: 1 }, e: { r: 4, c: 1 } }];
    XLSX.utils.book_append_sheet(workbook, ws, "教学安排");
    const loaded = readTimetableWorkbook(XLSX.write(workbook, { type: "buffer", bookType }), `课表.${bookType}`);
    assert.equal(loaded.sheets[0].rows[1][0], "课程");
    assert.equal(loaded.sheets[0].merges.length, 1);
  }
});
test("rejects oversized files, unsupported extensions and excessive sheet ranges", () => {
  assert.throws(() => readTimetableWorkbook(new Uint8Array(10 * 1024 * 1024 + 1), "课表.xlsx"), /10 MB/);
  assert.throws(() => readTimetableWorkbook(new Uint8Array([1]), "课表.exe"), /支持/);
  const workbook = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([["课程"]]); ws["!ref"] = "A1:AZ501";
  XLSX.utils.book_append_sheet(workbook, ws, "超大区域");
  assert.throws(() => readTimetableWorkbook(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }), "课表.xlsx"), /超过/);
});

test("reads Chinese UTF-8 CSV headers without corrupting course names", () => {
  const loaded = readTimetableWorkbook(new TextEncoder().encode("课程名,星期,节次,周次\n示例课,周一,1-2,1-3\n"), "课表.csv");
  const preview = previewTimetable(loaded.sheets[0], options);
  assert.equal(preview.courses[0].title, "示例课");
  assert.equal(preview.events.length, 3);
});
