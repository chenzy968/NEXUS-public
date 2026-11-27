import { open } from "node:fs/promises";
import { basename, extname, isAbsolute } from "node:path";
import { readTimetableWorkbook } from "../../shared/timetable-workbook.ts";
import type { TimetableWorkbook } from "../../shared/timetable";

/** Read the selected disk file directly instead of retaining a Chromium File handle. */
export async function readLocalTimetableFile(filePath: string): Promise<TimetableWorkbook> {
  if (!isAbsolute(filePath)) throw new Error("无法定位课表文件，请重新选择。");
  if (![".xlsx", ".xls", ".csv"].includes(extname(filePath).toLowerCase())) {
    throw new Error("请选择 .xlsx、.xls 或 .csv 文件。");
  }
  let file;
  try {
    file = await open(filePath, "r");
    const details = await file.stat();
    if (!details.isFile()) throw new Error("选择的是文件夹，请选择 Excel 文件。");
    if (!details.size || details.size > 10 * 1024 * 1024) throw new Error("请选择 10 MB 以内的 Excel 课表。");
    return readTimetableWorkbook(await file.readFile(), basename(filePath));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") throw new Error("找不到课表文件，文件可能已被移动或删除。请先保存到本机，再重新选择。");
    if (code === "EACCES" || code === "EPERM") throw new Error("无法访问课表文件，请检查文件权限，或将文件另存到本机后重试。");
    if (code === "EISDIR") throw new Error("选择的是文件夹，请选择 Excel 文件。");
    throw error;
  } finally { await file?.close(); }
}
