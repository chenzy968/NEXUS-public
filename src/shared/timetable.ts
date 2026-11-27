import { z } from "zod";
import type { ScheduleEvent, ScheduleEventInput } from "./domain";
import { COURSE_COLORS, DEFAULT_COURSE_OPACITY } from "./timetable-appearance.ts";
import { intentionalOverlap } from "./schedule-layers.ts";

const courseTitle = z.string().trim().min(1, "请输入课程名称").max(160, "课程名称不能超过 160 字");
export const timetableCourseChangesSchema = z.object({
  title: courseTitle.optional(),
  location: z.string().trim().max(160, "教室不能超过 160 字").optional(),
  teacher: z.string().trim().max(160, "教师不能超过 160 字").optional(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, "请选择有效颜色").transform(value => value.toUpperCase()).nullable().optional(),
  colorOpacity: z.number().min(0).max(100).optional(),
  lightCourse: z.boolean().optional()
}).strict().refine(value => Object.values(value).some(field => field !== undefined), "请先修改课程");
export type TimetableCourseChanges = z.infer<typeof timetableCourseChangesSchema>;
export interface TimetableCourseEdit { sourceTitle: string; changes: TimetableCourseChanges }
export interface TimetableSheet {
  id?: string;
  name: string;
  rows: string[][];
  merges: { startRow: number; endRow: number; startColumn: number; endColumn: number }[];
  courseEdits?: TimetableCourseEdit[];
}
export interface TimetableWorkbook { fileName: string; sheets: TimetableSheet[] }
export const timetableWorkbookSchema = z.object({
  fileName: z.string().min(1).max(240),
  sheets: z.array(z.object({
    id: z.string().uuid().optional(),
    name: z.string().max(240), rows: z.array(z.array(z.string().max(8000)).max(40)).max(500),
    merges: z.array(z.object({ startRow: z.number().int().min(0).max(499), endRow: z.number().int().min(0).max(499), startColumn: z.number().int().min(0).max(39), endColumn: z.number().int().min(0).max(39) })).max(20000),
    courseEdits: z.array(z.object({ sourceTitle: courseTitle, changes: timetableCourseChangesSchema })).max(1000).optional()
  })).min(1).max(20)
});
export interface ClassPeriod { start: string; end: string }
export interface TimetableOptions { semesterStart: string; weeks: number; periods: ClassPeriod[] }
export interface TimetableCourse {
  id?: string; sourceTitle: string; color?: string; colorOpacity: number; lightCourse?: boolean;
  title: string; weekday: number; weeks: number[]; start: string; end: string;
  location: string; teacher: string; sourceRow: number;
}
export interface TimetablePreview {
  format: "list" | "grid" | "unknown";
  courses: TimetableCourse[]; occurrences: number; events: ScheduleEventInput[]; warnings: string[];
}
export const DEFAULT_PERIODS: ClassPeriod[] = [
  ["08:00", "08:45"], ["08:55", "09:40"], ["10:10", "10:55"], ["11:05", "11:50"],
  ["14:00", "14:45"], ["14:55", "15:40"], ["16:10", "16:55"], ["17:05", "17:50"],
  ["18:30", "19:15"], ["19:25", "20:10"], ["20:20", "21:05"]
].map(([start, end]) => ({ start, end }));
export const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const timetableOptionsBase = z.object({
  semesterStart: z.string(),
  weeks: z.number().int().min(1).max(30),
  periods: z.array(z.object({ start: clock, end: clock }).refine(p => p.end > p.start, "节次结束须晚于开始")).min(1).max(16)
});
function validSemesterStart(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00+08:00`);
  // Midnight in China is 16:00 UTC on the previous day: Monday corresponds to Sunday UTC.
  return Number.isFinite(date.getTime()) && chinaDate(date) === value && date.getUTCDay() === 0;
}
function validatePeriods(value: TimetableOptions, ctx: z.RefinementCtx): void {
  value.periods.forEach((p, i) => {
    if (i > 0 && p.start < value.periods[i - 1].end) ctx.addIssue({ code: "custom", path: ["periods", i], message: "节次时间不能重叠" });
  });
}
// Course rules remain readable while the semester date is being edited.
export const timetableDraftOptionsSchema = timetableOptionsBase.superRefine(validatePeriods);
export const timetableOptionsSchema = timetableOptionsBase.extend({
  semesterStart: z.string().refine(validSemesterStart, "请选择第一教学周的周一")
}).superRefine(validatePeriods);
export const timetableCourseUpdateSchema = z.object({
  sheetId: z.string().uuid(), sourceTitle: courseTitle,
  changes: timetableCourseChangesSchema, options: timetableDraftOptionsSchema
}).strict();
export type TimetableCourseUpdate = z.infer<typeof timetableCourseUpdateSchema>;
export interface TimetableCourseUpdateResult { workbook: TimetableWorkbook; updated: number }

export function chinaDate(date: Date): string { return new Date(date.getTime() + 8 * 3_600_000).toISOString().slice(0, 10); }
export function defaultSemesterStart(): string {
  const today = new Date(`${chinaDate(new Date())}T00:00:00+08:00`);
  const weekday = new Date(today.getTime() + 8 * 3_600_000).getUTCDay() || 7;
  return chinaDate(new Date(today.getTime() - (weekday - 1) * 86_400_000));
}
export function parseWeekday(value: string): number | null {
  const match = value.trim().match(/^(?:(?:星期|周|礼拜)\s*)?([一二三四五六日天1-7])(?:\s|$|[（(\d])/);
  if (match) return "一二三四五六日".indexOf(match[1] === "天" ? "日" : match[1]) + 1 || Number(match[1]);
  const english = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].findIndex(d => value.trim().toLowerCase().startsWith(d));
  return english < 0 ? null : english + 1;
}
export function parseWeeks(value: string, total: number): number[] {
  if (!value.trim()) return Array.from({ length: total }, (_, i) => i + 1);
  const weeks = new Set<number>();
  for (const segment of value.split(/[,，、;；]/)) {
    const odd = /单|odd/i.test(segment), even = /双|even/i.test(segment);
    const token = segment.replace(/第|周|单|双|数|全|每|\(|\)|（|）|\s|odd|even/gi, "").replace(/[~～—–至]/g, "-");
    const match = token.match(/^(\d{1,2})(?:-(\d{1,2}))?$/) ?? (!token && /全|每|单|双|odd|even/i.test(segment) ? ["", "1", String(total)] : null);
    if (!match) throw new Error(`无法识别周次「${value}」`);
    const first = Number(match[1]), last = Number(match[2] ?? match[1]);
    if (first < 1 || last < first || last > 30) throw new Error(`周次「${value}」超出 1–30 周`);
    for (let week = first; week <= Math.min(last, total); week++) if (odd && !even ? week % 2 === 1 : even && !odd ? week % 2 === 0 : true) weeks.add(week);
  }
  return [...weeks].sort((a, b) => a - b);
}
function timeText(value: string): string | null {
  const match = value.trim().match(/^(\d{1,2})[:：](\d{2})(?::\d{2})?$/);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}
function periodNumbers(value: string): number[] {
  const text = value.replace(/[第节\s\[\]【】()（）]/g, "").replace(/[~～—–至]/g, "-");
  if (!/^\d{1,2}(?:[-,，、]\d{1,2})*$/.test(text)) return [];
  const numbers: number[] = [];
  for (const part of text.split(/[,，、]/)) {
    const [first, last = first] = part.split("-").map(Number);
    if (last < first || last > 16 || first < 1) return [];
    for (let n = first; n <= last; n++) numbers.push(n);
  }
  return numbers;
}
function courseTime(period: string, start: string, end: string, options: TimetableOptions): { start: string; end: string } {
  let from = timeText(start), to = timeText(end);
  if (!from || !to) {
    const range = period.match(/(\d{1,2}[:：]\d{2})\s*[-~～—–至]\s*(\d{1,2}[:：]\d{2})/);
    if (range) { from = timeText(range[1]); to = timeText(range[2]); }
    else {
      const indices = periodNumbers(period);
      if (indices.length) { from = options.periods[Math.min(...indices) - 1]?.start ?? null; to = options.periods[Math.max(...indices) - 1]?.end ?? null; }
    }
  }
  if (!from || !to || to <= from) throw new Error("缺少有效上课时间，请检查节次或开始 / 结束时间");
  return { start: from, end: to };
}
const aliases = {
  title: ["课程名称", "课程名", "课程", "课名", "名称", "course", "title"],
  weekday: ["星期", "星期几", "周几", "上课星期", "weekday", "day"],
  period: ["节次", "上课节次", "节数", "时间", "上课时间", "period"],
  weeks: ["周次", "上课周次", "教学周", "weeks"],
  location: ["教室", "教室名称", "上课地点", "地点", "教学地点", "location", "room"],
  teacher: ["教师", "上课教师", "任课教师", "授课教师", "老师", "teacher"],
  startPeriod: ["开始节次", "起始节次"], endPeriod: ["结束节次", "终止节次"],
  start: ["开始时间", "上课开始", "start"], end: ["结束时间", "下课时间", "end"]
};
function column(row: string[], name: keyof typeof aliases): number { return row.findIndex(cell => aliases[name].includes(cell.replace(/\s/g, "").toLowerCase())); }

export function previewTimetable(sheet: TimetableSheet, rawOptions: TimetableOptions): TimetablePreview {
  const options = timetableDraftOptionsSchema.parse(rawOptions);
  const result: TimetablePreview = { format: "unknown", courses: [], occurrences: 0, events: [], warnings: [] };
  const courseColors = new Map<string, string>();
  const add = (input: Pick<TimetableCourse, "title" | "weekday" | "location" | "teacher" | "sourceRow"> & { weeks: string; period: string; start?: string; end?: string }) => {
    try {
      if (!input.title.trim()) throw new Error("课程名称为空");
      const weeks = parseWeeks(input.weeks, options.weeks);
      if (!weeks.length) throw new Error("周次不在所选学期范围内");
      const time = courseTime(input.period, input.start ?? "", input.end ?? "", options);
      const sourceTitle = input.title.trim().slice(0, 160);
      const changes = sheet.courseEdits?.find(edit => edit.sourceTitle === sourceTitle)?.changes;
      if (!courseColors.has(sourceTitle)) courseColors.set(sourceTitle, COURSE_COLORS[courseColors.size % COURSE_COLORS.length].color);
      const color = changes?.color === null ? undefined : changes?.color ?? courseColors.get(sourceTitle);
      result.courses.push({
        sourceTitle, ...(sheet.id ? { id: `${sheet.id}:${sourceTitle}` } : {}),
        title: changes?.title ?? sourceTitle, weekday: input.weekday,
        location: changes?.location ?? input.location.trim().slice(0, 160),
        teacher: changes?.teacher ?? input.teacher.trim().slice(0, 160),
        ...(color ? { color } : {}), colorOpacity: changes?.colorOpacity ?? DEFAULT_COURSE_OPACITY, lightCourse: changes?.lightCourse, sourceRow: input.sourceRow, weeks, ...time
      });
    } catch (error) { result.warnings.push(`第 ${input.sourceRow} 行「${input.title.slice(0, 24)}」：${error instanceof Error ? error.message : "无法识别"}`); }
  };
  const listHeader = sheet.rows.findIndex((row, i) => i < 30 && column(row, "title") >= 0 && column(row, "weekday") >= 0);
  if (listHeader >= 0) {
    result.format = "list";
    const header = sheet.rows[listHeader];
    for (let i = listHeader + 1; i < sheet.rows.length; i++) {
      const row = sheet.rows[i];
      if (!row.some(cell => cell.trim())) continue;
      const get = (key: keyof typeof aliases) => row[column(header, key)] ?? "";
      const weekday = parseWeekday(get("weekday"));
      if (!weekday) { result.warnings.push(`第 ${i + 1} 行：无法识别星期「${get("weekday")}」，已跳过。`); continue; }
      const first = periodNumbers(get("startPeriod"))[0];
      const last = periodNumbers(get("endPeriod"))[0];
      add({ title: get("title"), weekday, location: get("location"), teacher: get("teacher"), weeks: get("weeks"), period: first && last ? `${first}-${last}` : get("period"), start: get("start"), end: get("end"), sourceRow: i + 1 });
    }
  } else {
    const headerIndex = sheet.rows.findIndex((row, i) => i < 30 && row.filter(cell => /星期|周[一二三四五六日天]|monday|tuesday|wednesday|thursday|friday/i.test(cell) && parseWeekday(cell)).length >= 3);
    if (headerIndex < 0) { result.warnings.push("未找到课表表头。请使用星期 × 节次的周课表，或包含「课程名称、星期、节次、周次」的明细表。"); return result; }
    result.format = "grid";
    const days = sheet.rows[headerIndex].map((cell, col) => ({ col, weekday: parseWeekday(cell) })).filter((d): d is { col: number; weekday: number } => d.weekday !== null);
    const firstDayColumn = Math.min(...days.map(d => d.col));
    for (let r = headerIndex + 1; r < sheet.rows.length; r++) {
      const row = sheet.rows[r];
      const label = row.slice(0, firstDayColumn).find(cell => periodNumbers(cell).length || /\d{1,2}[:：]\d{2}/.test(cell)) ?? "";
      for (const day of days) {
        const merge = sheet.merges.find(m => r >= m.startRow && r <= m.endRow && day.col >= m.startColumn && day.col <= m.endColumn);
        if (merge && (merge.startRow !== r || merge.startColumn !== day.col)) continue;
        const cell = row[day.col]?.trim();
        if (!cell || /^(无|休息|自习|午休|午间|晚间|—|-|\/)$/.test(cell)) continue;
        // Blank lines separate two courses sharing a day/period (for example odd/even weeks).
        for (const entry of cell.split(/\r?\n\s*\r?\n/)) {
          const lines = entry.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
          const inlineWeeks = entry.match(/(?:第)?\d{1,2}(?:\s*[-~～—–至,，、]\s*\d{1,2})*\s*周(?:[（(]?[单双][)）]?)?/);
          const weeksLine = lines.find(line => /^(?:周次|教学周)\s*[:：]/.test(line));
          const periodLine = entry.match(/(?:第)?\d{1,2}(?:\s*[-~～—–至,，、]\s*\d{1,2})*\s*节/);
          let period = periodLine?.[0] ?? label;
          if (merge && !periodLine) {
            const mergedPeriods = sheet.rows.slice(r, merge.endRow + 1).flatMap(line => line.slice(0, firstDayColumn).flatMap(periodNumbers));
            if (mergedPeriods.length) period = `${Math.min(...mergedPeriods)}-${Math.max(...mergedPeriods)}`;
          }
          const locationLine = lines.find(line => /^(?:地点|教室|上课地点)\s*[:：]/.test(line));
          const teacherLine = lines.find(line => /^(?:教师|老师|任课教师)\s*[:：]/.test(line));
          const extra = lines.slice(1).filter(line => line !== weeksLine && line !== locationLine && line !== teacherLine && !/周|节|\d{1,2}[:：]\d{2}/.test(line));
          add({ title: lines[0].replace(/^(?:课程|课程名称)\s*[:：]/, ""), weekday: day.weekday, period, weeks: weeksLine?.replace(/^[^:：]+[:：]/, "") ?? inlineWeeks?.[0] ?? "", location: locationLine?.replace(/^[^:：]+[:：]/, "") ?? extra.find(line => /教|楼|室|[A-Z]-?\d|\d{3}/i.test(line)) ?? "", teacher: teacherLine?.replace(/^[^:：]+[:：]/, "") ?? extra.find(line => !/教|楼|室|[A-Z]-?\d|\d{3}/i.test(line)) ?? "", sourceRow: r + 1 });
        }
      }
    }
  }
  const base = validSemesterStart(options.semesterStart) ? Date.parse(`${options.semesterStart}T00:00:00+08:00`) : null;
  const seen = new Set<string>();
  for (const course of result.courses) for (const week of course.weeks) {
    const key = JSON.stringify([course.title, week, course.weekday, course.start, course.end, course.location]);
    if (seen.has(key)) continue;
    seen.add(key);
    // Never expose importable calendar events until the date is valid.
    if (base === null) continue;
    const date = chinaDate(new Date(base + ((week - 1) * 7 + course.weekday - 1) * 86_400_000));
    const event: ScheduleEventInput = { lightCourse: course.lightCourse, title: course.title, location: course.location, notes: [`课表导入 · 第 ${week} 周`, course.teacher && `教师：${course.teacher}`].filter(Boolean).join("\n"), startAt: new Date(`${date}T${course.start}:00+08:00`).toISOString(), endAt: new Date(`${date}T${course.end}:00+08:00`).toISOString(), ...(course.id ? { timetableCourseId: course.id } : {}), ...(course.color ? { color: course.color, colorOpacity: course.colorOpacity } : {}) };
    result.events.push(event);
  }
  result.occurrences = seen.size;
  result.events.sort((a, b) => a.startAt.localeCompare(b.startAt));
  if (result.courses.length === 0 && result.warnings.length === 0) result.warnings.push("此工作表没有找到课程，请切换工作表或检查格式。");
  return result;
}
export function timetableEventKey(event: Pick<ScheduleEvent, "title" | "startAt" | "endAt" | "location">): string { return JSON.stringify([event.title.trim(), event.startAt, event.endAt, event.location.trim()]); }

/** Overrides refer to the original course name, so renaming never changes its identity. */
export function applyTimetableCourseEdit(workbook: TimetableWorkbook, input: TimetableCourseUpdate): TimetableWorkbook {
  const sheet = workbook.sheets.find(value => value.id === input.sheetId);
  if (!sheet) throw new Error("课表已更换，请重新打开课程编辑。");
  const preview = previewTimetable(sheet, input.options);
  if (!preview.courses.some(course => course.sourceTitle === input.sourceTitle)) throw new Error("未找到这门课程，请重新打开课表。");
  const previous = sheet.courseEdits?.find(edit => edit.sourceTitle === input.sourceTitle)?.changes;
  const edit = { sourceTitle: input.sourceTitle, changes: { ...previous, ...input.changes } };
  return { ...workbook, sheets: workbook.sheets.map(value => value === sheet ? {
    ...sheet, courseEdits: [...(sheet.courseEdits ?? []).filter(value => value.sourceTitle !== input.sourceTitle), edit]
  } : value) };
}

export interface TimetableScheduleEdit {
  courseId: string; previousEvents: ScheduleEventInput[]; previousTitle: string;
  changes: TimetableCourseChanges; dateReady: boolean;
}
/** Only tagged occurrences, or exact legacy timetable matches, belong to this course. */
export function planTimetableCourseScheduleEdit(events: ScheduleEvent[], edit: TimetableScheduleEdit): { next: ScheduleEvent[]; updated: number } {
  const legacyKeys = new Set(edit.previousEvents.map(timetableEventKey));
  let updated = 0;
  const next = events.map(event => {
    const legacy = !event.timetableCourseId && event.notes.startsWith("课表导入 ·");
    if (legacy && !edit.dateReady && event.title === edit.previousTitle) throw new Error("请先填写有效的学期日期，再同步已导入的课程。");
    if (event.timetableCourseId !== edit.courseId && !(legacy && legacyKeys.has(timetableEventKey(event)))) return event;
    updated++;
    const changes = edit.changes;
    const notes = changes.teacher === undefined ? event.notes : [
      ...event.notes.split("\n").filter(line => !/^教师[:：]/.test(line)),
      ...(changes.teacher ? [`教师：${changes.teacher}`] : [])
    ].join("\n");
    return {
      ...event, timetableCourseId: edit.courseId,
      ...(changes.title !== undefined ? { title: changes.title } : {}),
      ...(changes.location !== undefined ? { location: changes.location } : {}),
      ...(changes.color !== undefined ? { color: changes.color ?? undefined } : {}),
      ...(changes.colorOpacity !== undefined ? { colorOpacity: changes.colorOpacity } : {}),
      ...(changes.lightCourse !== undefined ? { lightCourse: changes.lightCourse } : {}), notes
    };
  });
  return { next, updated };
}

export function timetableFileErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if ((error instanceof Error && error.name === "NotFoundError") || /A requested file or directory could not be found/.test(message)) {
    return "找不到课表文件，文件可能已被移动或删除。请先保存到本机，再重新选择。";
  }
  return message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") || "文件读取失败，请重新选择 Excel 课表。";
}

/** Pure planning step, repeated inside the schedule write queue before committing. */
export function prepareTimetableImport<T extends ScheduleEventInput>(events: T[], existing: ScheduleEvent[]): { additions: T[]; skipped: number } {
  const known = new Set(existing.map(timetableEventKey));
  const additions: T[] = [];
  let skipped = 0;
  for (const event of events) {
    const key = timetableEventKey(event);
    if (known.has(key)) { skipped++; continue; }
    known.add(key);
    additions.push(event);
  }
  const intervals = [...existing, ...additions].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const imported = new Set<ScheduleEventInput>(additions);
  for (let i = 0; i < intervals.length; i++) {
    for (let j = i + 1; j < intervals.length && intervals[j].startAt < intervals[i].endAt; j++) {
      if (!imported.has(intervals[i]) && !imported.has(intervals[j])) continue;
      if (intentionalOverlap(intervals[i], intervals[j])) continue;
      throw new Error(`「${intervals[i].title}」与「${intervals[j].title}」时间重叠（${chinaDate(new Date(intervals[j].startAt))}），请调整后再导入。`);
    }
  }
  return { additions, skipped };
}
