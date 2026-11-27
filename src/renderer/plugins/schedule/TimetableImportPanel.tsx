import { useRef, useState, type DragEvent } from "react";
import { ChevronDown, Clock3, FileSpreadsheet, LoaderCircle, RefreshCw, Upload, X } from "lucide-react";
import { DEFAULT_PERIODS, type TimetableOptions, type TimetableWorkbook } from "../../../shared/timetable";

export function TimetableImportPanel({ workbook, sheetIndex, options, busy, dateError, onOptionsChange, onSheetChange, onChoose, onRead, onClose }: {
  workbook: TimetableWorkbook | null; sheetIndex: number; options: TimetableOptions; busy: boolean; dateError: string;
  onOptionsChange(value: TimetableOptions): void; onSheetChange(value: number): void;
  onChoose(): Promise<void>; onRead(file: File): Promise<void>; onClose(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  function drop(event: DragEvent) { event.preventDefault(); setDragging(false); if (!busy && event.dataTransfer.files[0]) void onRead(event.dataTransfer.files[0]); }
  function period(index: number, key: "start" | "end", value: string) {
    onOptionsChange({ ...options, periods: options.periods.map((item, current) => current === index ? { ...item, [key]: value } : item) });
  }
  return <aside className="timetable-setup calendar-import-panel" aria-label="导入课表">
    <header><h2>导入课表</h2><button type="button" className="icon-button" aria-label="收起导入面板" onClick={onClose} disabled={busy}><X size={15} /></button></header>
    <section className="timetable-setup-section">
      <input ref={input} type="file" accept=".xlsx,.xls,.csv" hidden onChange={event => { const node = event.currentTarget; if (node.files?.[0]) void onRead(node.files[0]).finally(() => { node.value = ""; }); }} />
      <button type="button" className={`timetable-upload ${dragging ? "is-dragging" : ""}`} disabled={busy} onClick={() => { if (window.nexus?.timetable.chooseFile) void onChoose(); else input.current?.click(); }} onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={drop}>
        <span className="timetable-upload-icon">{busy ? <LoaderCircle className="is-spinning" size={22} /> : <FileSpreadsheet size={22} />}</span>
        <strong>{workbook?.fileName ?? "选择或拖入 Excel"}</strong><small>.xlsx / .xls / .csv · 最大 10 MB</small>
        <span className="timetable-upload-link">{workbook ? <RefreshCw size={12} /> : <Upload size={12} />}{workbook ? "更换文件" : "选择文件"}</span>
      </button>
      {workbook && workbook.sheets.length > 1 ? <label className="timetable-field"><span>工作表</span><select aria-label="工作表" value={sheetIndex} disabled={busy} onChange={event => onSheetChange(Number(event.target.value))}>{workbook.sheets.map((sheet, index) => <option key={sheet.name} value={index}>{sheet.name}</option>)}</select></label> : null}
    </section>
    <section className="timetable-setup-section">
      <div className="timetable-section-title"><h2>学期设置</h2></div>
      <label className="timetable-field"><span>第 1 周的周一</span><input type="date" aria-label="学期开始日期" value={options.semesterStart} aria-invalid={!!dateError} aria-describedby="calendar-semester-hint" disabled={busy} onChange={event => onOptionsChange({ ...options, semesterStart: event.target.value })} /></label>
      <p id="calendar-semester-hint" className={`timetable-field-hint ${dateError ? "form-error" : ""}`} role={dateError ? "alert" : undefined}>{dateError || "按校历填写，确认课程的实际日期。"}</p>
      <label className="timetable-field"><span>学期周数</span><select value={options.weeks} disabled={busy} onChange={event => onOptionsChange({ ...options, weeks: Number(event.target.value) })}>{Array.from({ length: 30 }, (_, index) => <option key={index} value={index + 1}>{index + 1} 周</option>)}</select></label>
      <details className="timetable-periods"><summary><Clock3 size={14} /><span>节次与作息</span><small>{options.periods.length} 节</small><ChevronDown size={12} /></summary>
        {options.periods.map((item, index) => <div className="timetable-period-row" key={index}><span>第 {index + 1} 节</span><input aria-label={`第${index + 1}节开始`} type="time" value={item.start} disabled={busy} onChange={event => period(index, "start", event.target.value)} /><i>—</i><input aria-label={`第${index + 1}节结束`} type="time" value={item.end} disabled={busy} onChange={event => period(index, "end", event.target.value)} /></div>)}
        <div className="timetable-period-actions"><button type="button" disabled={busy} onClick={() => onOptionsChange({ ...options, periods: structuredClone(DEFAULT_PERIODS) })}>恢复默认</button><button type="button" disabled={busy || options.periods.length >= 16} onClick={() => onOptionsChange({ ...options, periods: [...options.periods, { start: "21:15", end: "22:00" }] })}>添加节次</button>{options.periods.length > 1 ? <button type="button" disabled={busy} onClick={() => onOptionsChange({ ...options, periods: options.periods.slice(0, -1) })}>移除末节</button> : null}</div>
      </details>
    </section>
  </aside>;
}
