import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import * as XLSX from "xlsx";
import { readLocalTimetableFile } from "../src/main/services/timetable-file.ts";
import { timetableFileErrorMessage } from "../src/shared/timetable.ts";

async function removeFixture(root: string): Promise<void> {
  assert.equal(dirname(resolve(root)), resolve(tmpdir()));
  assert.ok(basename(root).startsWith("nexus-timetable-"));
  await rm(root, { recursive: true, force: true });
}

test("reads a real Excel file from a Chinese path including spaces and parentheses", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-timetable-"));
  try {
    const directory = join(root, "微信课表 (1)"); await mkdir(directory);
    const path = join(directory, "我的课表 (1).xlsx");
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["课程名", "星期", "节次"], ["课程 A", "星期一", "1-2"]]), "课程");
    await writeFile(path, XLSX.write(book, { type: "buffer", bookType: "xlsx" }));
    const result = await readLocalTimetableFile(path);
    assert.equal(result.fileName, "我的课表 (1).xlsx");
    assert.equal(result.sheets[0].rows[1][0], "课程 A");
  } finally { await removeFixture(root); }
});
test("reports a moved or deleted file without exposing a raw filesystem error", async () => {
  const path = join(tmpdir(), `missing-nexus-${Date.now()}.xlsx`);
  await assert.rejects(readLocalTimetableFile(path), /找不到课表文件.*保存到本机/);
});
test("rejects folders and unrelated file types", async () => {
  const root = await mkdtemp(join(tmpdir(), "nexus-timetable-"));
  try {
    const folder = join(root, "课表.xlsx"); await mkdir(folder);
    await assert.rejects(readLocalTimetableFile(folder), /文件夹/);
    await assert.rejects(readLocalTimetableFile(join(root, "笔记.txt")), /请选择/);
    await assert.rejects(readLocalTimetableFile("relative.xlsx"), /重新选择/);
  } finally { await removeFixture(root); }
});
test("translates the exact Chromium NotFoundError reported by the user", () => {
  const error = new Error("A requested file or directory could not be found at the time an operation was processed.");
  error.name = "NotFoundError";
  assert.match(timetableFileErrorMessage(error), /找不到课表文件/);
  assert.equal(timetableFileErrorMessage(new Error("Error invoking remote method 'timetable:choose-file': Error: 找不到课表文件")), "找不到课表文件");
});
