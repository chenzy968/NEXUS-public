import * as XLSX from "xlsx";
import type { TimetableWorkbook } from "./timetable";

export function readTimetableWorkbook(data: Uint8Array, fileName: string): TimetableWorkbook {
  if (data.byteLength === 0 || data.byteLength > 10 * 1024 * 1024) throw new Error("请选择 10 MB 以内的 Excel 课表。");
  if (!/\.(xlsx|xls|csv)$/i.test(fileName)) throw new Error("支持 .xlsx、.xls 和 .csv 文件。");
  const csv = /\.csv$/i.test(fileName);
  let source: Uint8Array | string = data;
  if (csv) {
    try { source = new TextDecoder("utf-8", { fatal: true }).decode(data); }
    catch { throw new Error("请将 CSV 保存为 UTF-8 编码后重试。"); }
  }
  const workbook = XLSX.read(source, { type: csv ? "string" : "array", cellHTML: false, cellFormula: false, sheetRows: 501 });
  const sheets = workbook.SheetNames.slice(0, 20).map(name => {
    const sheet = workbook.Sheets[name];
    const range = XLSX.utils.decode_range(sheet["!fullref"] ?? sheet["!ref"] ?? "A1");
    if (range.e.r >= 500 || range.e.c >= 40) throw new Error(`「${name}」超过 500 行 / 40 列，请只保留需要导入的课表区域。`);
    const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: "", blankrows: true, range: { s: { r: 0, c: 0 }, e: range.e } });
    return { name, rows: rows.map(row => row.map(cell => String(cell).slice(0, 8000))), merges: (sheet["!merges"] ?? []).map(m => ({ startRow: m.s.r, endRow: m.e.r, startColumn: m.s.c, endColumn: m.e.c })) };
  });
  if (!sheets.length) throw new Error("文件没有可读取的工作表。");
  return { fileName: fileName.slice(0, 240), sheets };
}
