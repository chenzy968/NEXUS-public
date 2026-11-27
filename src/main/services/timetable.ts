import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { app } from "electron";
import { applyTimetableCourseEdit, previewTimetable, timetableCourseUpdateSchema, timetableOptionsSchema, timetableWorkbookSchema, type TimetableWorkbook, type TimetableCourseUpdateResult } from "../../shared/timetable";
import { readTimetableWorkbook } from "../../shared/timetable-workbook";
import { readLocalTimetableFile } from "./timetable-file";
import { updateTimetableCourseEvents } from "./schedule";

function workbookPath(): string { return join(app.getPath("userData"), "timetable-workbook.json"); }
let workbookWriteChain = Promise.resolve();
function withWorkbookLock<T>(operation: () => Promise<T>): Promise<T> {
  const pending = workbookWriteChain.then(operation);
  workbookWriteChain = pending.then(() => undefined, () => undefined);
  return pending;
}

async function readSavedWorkbook(): Promise<TimetableWorkbook | null> {
  try { return timetableWorkbookSchema.parse(JSON.parse(await readFile(workbookPath(), "utf8"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Unable to restore timetable", error);
    return null;
  }
}

export async function loadTimetableWorkbook(): Promise<TimetableWorkbook | null> {
  return withWorkbookLock(async () => {
    const workbook = await readSavedWorkbook();
    if (!workbook || workbook.sheets.every(sheet => sheet.id)) return workbook;
    return saveTimetableWorkbook(withSheetIds(workbook));
  });
}

function withSheetIds(workbook: TimetableWorkbook): TimetableWorkbook {
  return { ...workbook, sheets: workbook.sheets.map(sheet => ({ ...sheet, id: sheet.id ?? randomUUID() })) };
}
async function saveReadWorkbook(workbook: TimetableWorkbook): Promise<TimetableWorkbook> {
  const previous = await readSavedWorkbook();
  const source = (value: TimetableWorkbook) => JSON.stringify({
    fileName: value.fileName, sheets: value.sheets.map(({ name, rows, merges }) => ({ name, rows, merges }))
  });
  // Reopening the same source retains user edits and stable course identities.
  return saveTimetableWorkbook(withSheetIds(previous && source(previous) === source(workbook) ? previous : workbook));
}

export async function readAndSaveTimetable(data: Uint8Array, fileName: string): Promise<TimetableWorkbook> {
  return withWorkbookLock(() => saveReadWorkbook(readTimetableWorkbook(data, fileName)));
}

export async function readAndSaveTimetableFile(filePath: string): Promise<TimetableWorkbook> {
  return withWorkbookLock(async () => saveReadWorkbook(await readLocalTimetableFile(filePath)));
}

export async function updateTimetableCourse(rawInput: unknown): Promise<TimetableCourseUpdateResult> {
  const input = timetableCourseUpdateSchema.parse(rawInput);
  return withWorkbookLock(async () => {
    const previous = await readSavedWorkbook();
    if (!previous) throw new Error("请先读取课表文件。");
    const workbook = applyTimetableCourseEdit(previous, input);
    const sheet = previous.sheets.find(value => value.id === input.sheetId)!;
    const before = previewTimetable(sheet, input.options);
    const course = before.courses.find(value => value.sourceTitle === input.sourceTitle)!;
    const after = previewTimetable(workbook.sheets.find(value => value.id === input.sheetId)!, input.options).courses.find(value => value.sourceTitle === input.sourceTitle)!;
    const updated = await updateTimetableCourseEvents({
      courseId: course.id!, previousTitle: course.title,
      previousEvents: before.events.filter(event => event.timetableCourseId === course.id),
      changes: { ...input.changes, color: after.color ?? null, colorOpacity: after.colorOpacity }, dateReady: timetableOptionsSchema.safeParse(input.options).success
    }, async () => { await saveTimetableWorkbook(workbook); }, async () => { await saveTimetableWorkbook(previous); });
    return { workbook, updated };
  });
}

async function saveTimetableWorkbook(input: TimetableWorkbook): Promise<TimetableWorkbook> {
  const workbook = timetableWorkbookSchema.parse(input);
  const serialized = JSON.stringify(workbook);
  if (Buffer.byteLength(serialized) > 5 * 1024 * 1024) throw new Error("课表文字内容过多，请只保留需要导入的工作表。");
  await mkdir(app.getPath("userData"), { recursive: true });
  const temporary = `${workbookPath()}.${randomUUID()}.tmp`;
  try { await writeFile(temporary, serialized, "utf8"); await rename(temporary, workbookPath()); }
  finally { await rm(temporary, { force: true }).catch(() => undefined); }
  return workbook;
}
