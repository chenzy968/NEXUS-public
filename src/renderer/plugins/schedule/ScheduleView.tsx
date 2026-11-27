import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowRight, CalendarDays, CheckCheck, ChevronLeft, ChevronRight, FileSpreadsheet, LayoutGrid, List, LoaderCircle, Plus, Settings2 } from "lucide-react";
import { buildCalendarWeek, buildUndatedCourseWeek, mondayOf, shiftDate, teachingWeek, type CalendarItem } from "../../../shared/calendar";
import { calendarAxisIndex, calendarAxisNodes, calendarDisplay, calendarLookAhead, calendarWindowDays, type CalendarDisplay } from "../../../shared/calendar-display";
import { arrangeCalendarLayers } from "../../../shared/schedule-layers";
import type { ScheduleEvent, ScheduleEventInput } from "../../../shared/domain";
import { DEFAULT_PERIODS, WEEKDAYS, chinaDate, prepareTimetableImport, previewTimetable, timetableDraftOptionsSchema, timetableOptionsSchema, timetableFileErrorMessage, type TimetableCourse, type TimetableCourseChanges, type TimetableOptions, type TimetableSheet, type TimetableWorkbook } from "../../../shared/timetable";
import { isMovableReminder } from "../../../shared/reminders";
import { buildTimetableTimeline } from "../../../shared/timetable-layout";
import { useNexusData } from "../../lib/NexusDataContext";
import { CourseEditor } from "../timetable/CourseEditor";
import { TimetableSettings } from "../timetable/TimetableSettings";
import { CalendarCard } from "./CalendarCard";
import { EventEditor } from "./EventEditor";
import { TimetableImportPanel } from "./TimetableImportPanel";
import { CALENDAR_AXIS_WIDTH, CalendarTimeAxis, useCalendarColumnMotion, useCalendarToday } from "./CalendarTimeAxis";
import "../timetable/timetable.css";
import "./schedule.css";

const OPTIONS_KEY = "nexus.timetable.options.v1";
const DISPLAY_KEY = "nexus.timetable.display.v1";
function initialOptions(): TimetableOptions {
  try { const value = timetableDraftOptionsSchema.safeParse(JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "null")); if (value.success) return value.data; } catch { /* Use empty semester settings for a new profile. */ }
  return { semesterStart: "", weeks: 20, periods: structuredClone(DEFAULT_PERIODS) };
}
function initialDisplay(): CalendarDisplay {
  try { return calendarDisplay(JSON.parse(localStorage.getItem(DISPLAY_KEY) ?? "null")); } catch { return calendarDisplay(null); }
}
export function ScheduleView({ compact = false, revealEventId }: { compact?: boolean; revealEventId?: string } = {}) {
  const { schedule, refreshSchedule, saveEvent, deleteEvent } = useNexusData();
  const today = useCalendarToday();
  const [display, setDisplay] = useState(initialDisplay);
  const { truncateTitles, lookAheadDays } = display;
  const [options, setOptions] = useState(initialOptions);
  const [browsedWeek, setBrowsedWeek] = useState<string | null>(null);
  const todayWeek = mondayOf(today);
  const weekStart = browsedWeek ?? todayWeek;
  const [axisSelection, setAxisSelection] = useState<string | null>(null);
  const [draftAxisDay, setDraftAxisDay] = useState(0);
  const [mode, setMode] = useState<"week" | "list">(compact ? "list" : "week");
  const [importOpen, setImportOpen] = useState(false);
  const [workbook, setWorkbook] = useState<TimetableWorkbook | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [draftSelection, setDraftSelection] = useState<{ sheet: TimetableSheet; week: number } | null>(null);
  const [busy, setBusy] = useState<"read" | "import" | "edit" | null>(null);
  const [editingCourse, setEditingCourse] = useState<{ course: TimetableCourse; event?: ScheduleEvent } | null>(null);
  const [editingEvent, setEditingEvent] = useState<{ event: ScheduleEvent | null; date: string; initial?: ScheduleEventInput } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [receipt, setReceipt] = useState<{ imported: number; skipped: number } | null>(null);
  const revision = useRef(0);
  const board = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLElement>(null);
  const sheet = workbook?.sheets[sheetIndex];
  const validation = timetableOptionsSchema.safeParse(options);
  const issues = validation.success ? [] : validation.error.issues;
  const dateIssue = issues.find(issue => issue.path[0] === "semesterStart");
  const dateReady = !dateIssue;
  const dateError = options.semesterStart ? dateIssue?.message ?? "" : "";
  const settingsError = issues.find(issue => issue.path[0] !== "semesterStart")?.message ?? "";
  const preview = useMemo(() => {
    if (!sheet || settingsError) return null;
    try { return previewTimetable(sheet, options); } catch { return null; }
  }, [sheet, options, settingsError]);
  const firstCourseWeek = Math.min(...(preview?.courses.flatMap(course => course.weeks) ?? []));
  const draftWeek = Math.min(options.weeks, (draftSelection?.sheet === sheet ? draftSelection?.week : Number.isFinite(firstCourseWeek) ? firstCourseWeek : 1) ?? 1);
  const calendarWeek = dateReady ? teachingWeek(weekStart, options.semesterStart) : null;
  const undated = importOpen && !dateReady && !!preview?.courses.length;
  const selectedTeachingWeek = undated ? draftWeek : calendarWeek && calendarWeek >= 1 && calendarWeek <= options.weeks ? calendarWeek : "";
  const displayedLookAhead = !undated && browsedWeek === null ? calendarLookAhead(today, lookAheadDays) : 0;
  const visibleDays = useMemo(() => calendarWindowDays(weekStart, displayedLookAhead), [weekStart, displayedLookAhead]);
  const rangeStart = visibleDays[0].date, rangeEnd = visibleDays[6].date;
  const items = useMemo(() => undated
    ? buildUndatedCourseWeek(preview?.courses ?? [], draftWeek)
    : buildCalendarWeek(schedule, preview, rangeStart, importOpen && dateReady),
  [undated, preview, draftWeek, schedule, rangeStart, importOpen, dateReady]);
  const timeline = useMemo(() => buildTimetableTimeline(settingsError ? DEFAULT_PERIODS : options.periods, items), [settingsError, options.periods, items]);
  const dayLayouts = useMemo(() => visibleDays.map(day => arrangeCalendarLayers(items.filter(item => item.dayIndex === day.index))), [items, visibleDays]);
  const axisIndex = undated ? draftAxisDay : calendarAxisIndex(visibleDays.map(day => day.date), today, axisSelection);
  const axisDay = axisIndex === null ? null : visibleDays[axisIndex];
  const axisItems = useMemo(() => items.filter(item => item.dayIndex === axisIndex), [items, axisIndex]);
  const axisNodes = useMemo(() => calendarAxisNodes(axisItems), [axisItems]);
  const axisLabel = axisDay ? undated ? WEEKDAYS[axisDay.weekday - 1] : axisDay.date : "";
  const dayWidth = (day: typeof dayLayouts[number]) => Math.max(day.lanes * 124, day.placements.some(item => item.upper) ? 240 : 124);
  const gridColumns = dayLayouts.flatMap((day, index) => [...(index === axisIndex ? [`${CALENDAR_AXIS_WIDTH}px`] : []), `minmax(${dayWidth(day)}px, 1fr)`]).join(" ");
  useCalendarColumnMotion(board, `${mode}-${weekStart}-${displayedLookAhead}-${axisIndex}-${undated}-${importOpen}-${dayLayouts.map(day => day.lanes).join(",")}`);
  const importPlan = useMemo(() => {
    if (!preview || !dateReady) return { additions: [], skipped: 0, conflict: "" };
    try {
      const now = Date.now();
      return { ...prepareTimetableImport(preview.events, schedule.filter(event => !isMovableReminder(event, now))), conflict: "" };
    }
    catch (cause) { return { additions: [], skipped: 0, conflict: cause instanceof Error ? cause.message : "课程时间存在冲突。" }; }
  }, [preview, dateReady, schedule]);
  const uniqueCount = new Set(items.map(item => item.event?.id ?? item.key)).size;

  useEffect(() => {
    if (timetableDraftOptionsSchema.safeParse(options).success) localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
    setReceipt(null);
  }, [options, sheetIndex]);
  useEffect(() => { localStorage.setItem(DISPLAY_KEY, JSON.stringify(display)); }, [display]);
  const revealStart = revealEventId ? schedule.find(event => event.id === revealEventId)?.startAt : undefined;
  useEffect(() => {
    if (!revealStart) return;
    viewDate(chinaDate(new Date(revealStart)));
    setMode("list");
  }, [revealStart, revealEventId]);
  useEffect(() => {
    if (!revealEventId) return;
    const card = page.current?.querySelector(`[data-event-id="${CSS.escape(revealEventId)}"]`);
    card?.setAttribute("data-assistant-item", "");
    card?.scrollIntoView({ block: "nearest", inline: "nearest" });
    return () => card?.removeAttribute("data-assistant-item");
  }, [items, mode, revealEventId]);
  useEffect(() => () => { revision.current++; }, []);
  useEffect(() => {
    let cancelled = false;
    const version = revision.current;
    void window.nexus?.timetable.load().then(saved => { if (!cancelled && version === revision.current && saved) setWorkbook(saved); }).catch(() => { /* Import remains available. */ });
    return () => { cancelled = true; };
  }, []);

  function selectTeachingWeek(week: number) {
    setAxisSelection(null);
    if (sheet) setDraftSelection({ sheet, week });
    if (dateReady) setBrowsedWeek(shiftDate(options.semesterStart, (week - 1) * 7));
  }
  function updateOptions(next: TimetableOptions) {
    if (next.semesterStart !== options.semesterStart) {
      setAxisSelection(null);
      const week = typeof selectedTeachingWeek === "number" ? selectedTeachingWeek : draftWeek;
      if (sheet) setDraftSelection({ sheet, week });
      if (timetableOptionsSchema.safeParse(next).success) setBrowsedWeek(shiftDate(next.semesterStart, (week - 1) * 7));
    }
    setOptions(next);
  }
  function focusSource(target: TimetableSheet) {
    try {
      const source = previewTimetable(target, options);
      const week = Math.min(...source.courses.flatMap(course => course.weeks));
      if (Number.isFinite(week)) {
        setAxisSelection(null);
        setDraftSelection({ sheet: target, week });
        if (dateReady) setBrowsedWeek(shiftDate(options.semesterStart, (week - 1) * 7));
      }
    } catch { /* Settings errors are shown beside the import controls. */ }
  }
  function useWorkbook(data: TimetableWorkbook) {
    setWorkbook(data); setSheetIndex(0); setDraftSelection(null); setNotice(""); focusSource(data.sheets[0]);
  }
  function viewDate(date: string) { setBrowsedWeek(mondayOf(date)); setAxisSelection(date); }
  function moveWeek(days: number) {
    setBrowsedWeek(previous => shiftDate(previous ?? todayWeek, days));
    setAxisSelection(null);
  }
  function viewToday() { setBrowsedWeek(null); setAxisSelection(null); }
  function changeLookAhead(value: number) {
    setDisplay(previous => calendarDisplay({ ...previous, lookAheadDays: value }));
    setAxisSelection(null);
  }
  async function chooseFile() {
    const version = ++revision.current;
    setBusy("read"); setError(""); setReceipt(null);
    try { const data = await window.nexus?.timetable.chooseFile(); if (version === revision.current && data) useWorkbook(data); }
    catch (cause) { if (version === revision.current) setError(timetableFileErrorMessage(cause)); }
    finally { if (version === revision.current) setBusy(null); }
  }
  async function readFile(file: File) {
    const version = ++revision.current;
    setBusy("read"); setError(""); setReceipt(null);
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("请选择 10 MB 以内的课表。");
      let data = await window.nexus?.timetable.readFile?.(file);
      if (!data) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        data = window.nexus?.timetable ? await window.nexus.timetable.read(bytes, file.name) : (await import("../../../shared/timetable-workbook")).readTimetableWorkbook(bytes, file.name);
      }
      if (version === revision.current) useWorkbook(data);
    } catch (cause) { if (version === revision.current) setError(timetableFileErrorMessage(cause)); }
    finally { if (version === revision.current) setBusy(null); }
  }
  async function importCourses() {
    if (!preview?.events.length || !validation.success || importPlan.conflict || busy) return;
    const version = ++revision.current;
    setBusy("import"); setError(""); setNotice("");
    try {
      if (!window.nexus?.timetable) throw new Error("请在 NEXUS 桌面版中确认导入。");
      const result = await window.nexus.timetable.importEvents(preview.events);
      await refreshSchedule(); if (version === revision.current) setReceipt(result);
    } catch (cause) { if (version === revision.current) setError(timetableFileErrorMessage(cause)); }
    finally { if (version === revision.current) setBusy(null); }
  }
  function editItem(item: CalendarItem) {
    if (busy) return;
    if (item.course) setEditingCourse({ course: item.course, event: item.event });
    else if (item.event) setEditingEvent({ event: item.event, date: item.date });
  }
  async function saveCourse(changes: TimetableCourseChanges, occurrence?: ScheduleEvent) {
    if (!editingCourse || !sheet?.id || busy) return;
    if (!window.nexus?.timetable.updateCourse) throw new Error("请在 NEXUS 桌面版中编辑课程。");
    const version = ++revision.current;
    setBusy("edit"); setReceipt(null); setNotice("");
    try {
      if (Object.keys(changes).length) {
        const result = await window.nexus.timetable.updateCourse({ sheetId: sheet.id, sourceTitle: editingCourse.course.sourceTitle, changes, options });
        if (version !== revision.current) return;
        setWorkbook(result.workbook); setDraftSelection({ sheet: result.workbook.sheets[sheetIndex], week: draftWeek });
        setNotice(`已更新这门课的所有周次${result.updated ? `，同步 ${result.updated} 次日程` : ""}。`);
      }
      if (occurrence) {
        const current = (await window.nexus.schedule.list()).find(value => value.id === occurrence.id);
        if (!current) throw new Error("这次课程已不存在，请刷新后重试。");
        await saveEvent({ ...current, annotation: occurrence.annotation, annotationNote: occurrence.annotationNote });
        setNotice("本次课程标记已保存。");
      }
      setEditingCourse(null); await refreshSchedule();
    } finally { if (version === revision.current) setBusy(null); }
  }
  async function saveOrdinaryEvent(input: ScheduleEventInput) {
    if (busy) return;
    const version = ++revision.current;
    setBusy("edit"); setNotice(""); setReceipt(null);
    try {
      const saved = await saveEvent(input);
      if (version !== revision.current) return;
      setEditingEvent(null);
      const date = chinaDate(new Date(saved.startAt));
      if (date === today) viewToday(); else viewDate(date);
      setNotice("日程已保存。");
    } finally { if (version === revision.current) setBusy(null); }
  }
  async function removeOccurrence(id: string) {
    if (busy) return;
    const version = ++revision.current;
    setBusy("edit"); setReceipt(null);
    try { await deleteEvent(id); if (version === revision.current) { setEditingCourse(null); setEditingEvent(null); setNotice("已将本次安排移入回收站。"); } }
    finally { if (version === revision.current) setBusy(null); }
  }

  return <main className="plugin-page timetable-page unified-schedule-page" ref={page}>
    <header className="plugin-page-header calendar-page-header"><h1>日程</h1><div className="calendar-page-actions"><button type="button" className="plugin-secondary-button" disabled={!!busy} aria-expanded={importOpen} onClick={() => setImportOpen(value => !value)}><FileSpreadsheet size={14} />导入课表</button><button type="button" className="plugin-primary-button" disabled={!!busy || undated} onClick={() => setEditingEvent({ event: null, date: axisDay?.date ?? rangeStart })}><Plus size={15} />新建日程</button></div></header>
    <div className={`timetable-workspace calendar-workspace ${importOpen ? "has-import-panel" : ""}`}>
      {importOpen ? <TimetableImportPanel workbook={workbook} sheetIndex={sheetIndex} options={options} busy={!!busy} dateError={dateError} onOptionsChange={updateOptions} onSheetChange={index => { setSheetIndex(index); setDraftSelection(null); if (workbook) focusSource(workbook.sheets[index]); }} onChoose={chooseFile} onRead={readFile} onClose={() => setImportOpen(false)} /> : null}
      <section className="timetable-preview-panel calendar-panel" aria-label="日程与课程" aria-busy={!!busy}>
        <header className="calendar-toolbar">
          <div className="calendar-week-navigation"><button type="button" className="icon-button" aria-label="上一周" disabled={undated} onClick={() => moveWeek(-7)}><ChevronLeft size={16} /></button><button type="button" className="calendar-today-button" disabled={undated} onClick={viewToday}>今天</button><button type="button" className="icon-button" aria-label="下一周" disabled={undated} onClick={() => moveWeek(7)}><ChevronRight size={16} /></button>{undated ? <span className="calendar-undated-label">填写学期日期后显示实际日期</span> : <label className="calendar-date-range"><input type="date" aria-label="查看日期" value={rangeStart} onChange={event => { if (event.target.value) viewDate(event.target.value); }} /><span>— {rangeEnd.slice(5).replace("-", "/")}</span></label>}</div>
          <div className="calendar-view-controls">{preview?.courses.length ? <select className="calendar-teaching-week" aria-label="教学周" value={selectedTeachingWeek} onChange={event => selectTeachingWeek(Number(event.target.value))}><option value="" disabled>学期外</option>{Array.from({ length: options.weeks }, (_, index) => <option key={index} value={index + 1}>第 {index + 1} 周</option>)}</select> : null}<div className="calendar-mode-switch" role="group" aria-label="日程显示方式"><button type="button" aria-label="周视图" aria-pressed={mode === "week"} onClick={() => setMode("week")}><LayoutGrid size={15} /></button><button type="button" aria-label="列表视图" aria-pressed={mode === "list"} onClick={() => setMode("list")}><List size={15} /></button></div><button type="button" className="icon-button" aria-label="日程设置" title="日程设置" onClick={() => setSettingsOpen(true)}><Settings2 size={16} /></button></div>
        </header>
        <div className="calendar-summary"><span>{undated ? `导入预览 · 第 ${draftWeek} 周` : displayedLookAhead ? `7 天 · ${uniqueCount} 项` : `${uniqueCount} 项`}</span>{importOpen && preview ? <span>已识别 {new Set(preview.courses.map(course => course.sourceTitle)).size} 门课 · {preview.occurrences} 次课</span> : null}{items.some(item => item.pending) ? <span>虚线卡片为待导入课程</span> : null}</div>
        {importOpen && preview?.courses.length && !items.some(item => item.kind === "course") && Number.isFinite(firstCourseWeek) ? <div className="timetable-week-notice"><span>本周暂无课程</span><button type="button" onClick={() => selectTeachingWeek(firstCourseWeek)}>查看第 {firstCourseWeek} 周<ArrowRight size={12} /></button></div> : !items.length ? <div className="calendar-empty-note">{undated ? "本周暂无课程" : "本周暂无安排"}</div> : null}
        {mode === "week" ? <div className="timetable-board-scroll"><div ref={board} className={`timetable-board calendar-dynamic-board ${truncateTitles ? "has-truncated-titles" : ""}`} key={`${sheetIndex}-${undated ? draftWeek : weekStart}`} style={{ gridTemplateRows: timeline.templateRows, gridTemplateColumns: gridColumns, minWidth: (axisIndex === null ? 0 : CALENDAR_AXIS_WIDTH) + dayLayouts.reduce((sum, day) => sum + dayWidth(day), 0) }}>
          {axisIndex !== null && <>
          <div className="calendar-axis-heading" data-calendar-column="axis-heading" aria-label={`${axisLabel}的时间轴`} style={{ gridColumn: axisIndex + 1 }}><strong>时间</strong></div>
          <CalendarTimeAxis nodes={axisNodes} rowAt={timeline.rowAt} column={axisIndex + 1} label={axisLabel} layoutKey={`${truncateTitles}-${timeline.templateRows}-${items.map(item => `${item.key}:${item.title}:${item.location}:${item.teacher}`).join("|")}`} />
          </>}
          {visibleDays.map((day, index) => {
            const { placements, lanes } = dayLayouts[index];
            const weekday = WEEKDAYS[day.weekday - 1], isToday = !undated && day.date === today;
            return <section className={`timetable-day ${day.weekday > 5 ? "is-weekend" : ""} ${isToday ? "is-today" : ""}`} key={day.date} data-date={undated ? undefined : day.date} data-calendar-column={`day-${day.date}`} style={{ gridColumn: index + 1 + (axisIndex !== null && index >= axisIndex ? 1 : 0) }}><header><button type="button" className="calendar-day-header-button" aria-label={`查看${undated ? weekday : day.date}的时间轴`} aria-pressed={index === axisIndex} onClick={() => { if (undated) setDraftAxisDay(index); else setAxisSelection(isToday ? null : day.date); }}><strong>{weekday}{isToday ? " · 今天" : day.nextWeek ? " · 下周" : ""}</strong><span>{undated ? "—" : day.date.slice(5).replace("-", "/")}</span></button></header><div className="timetable-day-body" style={{ gridTemplateColumns: `repeat(${lanes}, minmax(0, 1fr))` }}>
              {timeline.ticks.slice(0, -1).map(tick => <div className="timetable-time-line" aria-hidden="true" key={tick.time} style={{ gridRow: tick.row }} />)}
              {placements.map(({ course: item, lane, lanes: groupLanes, upper, covered }) => { const placement = timeline.place(item); return <CalendarCard key={item.key} item={item} onEdit={() => editItem(item)} style={{ gridRow: `${placement.startRow} / ${placement.endRow}`, gridColumn: groupLanes === 1 ? "1 / -1" : lane + 1, zIndex: upper ? 3 : 1, marginLeft: upper ? "44%" : undefined, marginRight: covered ? "44%" : undefined }} />; })}
            </div></section>;
          })}
        </div></div> : <div className={`calendar-list ${truncateTitles ? "has-truncated-titles" : ""}`} aria-label="所示日期的日程列表">{visibleDays.map(day => { const daily = items.filter(item => item.dayIndex === day.index); return daily.length ? <section key={day.date} data-date={undated ? undefined : day.date}><h2>{WEEKDAYS[day.weekday - 1]}{day.nextWeek ? " · 下周" : ""}<span>{undated ? "" : day.date}</span></h2><div>{daily.map(item => <CalendarCard key={item.key} item={item} onEdit={() => editItem(item)} />)}</div></section> : null; })}</div>}
        <div className="timetable-feedback" aria-live="polite">
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {importOpen && settingsError ? <p className="form-error" role="alert">{settingsError}</p> : null}
          {importOpen && importPlan.conflict ? <p className="form-error" role="alert">{importPlan.conflict}</p> : null}
          {importOpen && preview?.warnings.length ? <details className="timetable-warnings" open><summary>{preview.warnings.length} 条内容未导入，请检查</summary><ul>{preview.warnings.slice(0, 30).map((warning, index) => <li key={index}>{warning}</li>)}</ul></details> : null}
          {receipt ? <div className="timetable-receipt" role="status"><CheckCheck size={16} /><span>已导入 {receipt.imported} 次课程{receipt.skipped ? `，跳过 ${receipt.skipped} 次重复课程` : ""}。</span></div> : null}
          {notice ? <div className="timetable-receipt" role="status"><CheckCheck size={16} /><span>{notice}</span></div> : null}
        </div>
        {importOpen ? <footer className="timetable-import-footer"><div><div><strong>{!dateReady ? "请先填写学期日期" : importPlan.skipped && !importPlan.additions.length ? "课程已在日程中" : "确认后加入日程"}</strong><p>{importPlan.skipped ? `${importPlan.skipped} 次重复课程将跳过` : "确认前不会写入课程"}</p></div></div><button type="button" className="plugin-primary-button" disabled={!preview?.events.length || !validation.success || !!importPlan.conflict || !importPlan.additions.length || !!busy} onClick={() => void importCourses()}>{busy === "import" ? <LoaderCircle className="is-spinning" size={15} /> : <ArrowDownToLine size={15} />}{busy === "import" ? "正在导入" : `导入${importPlan.additions.length ? ` ${importPlan.additions.length} 次课程` : "课表"}`}</button></footer> : null}
      </section>
    </div>
    {editingCourse ? <CourseEditor onEditOccurrence={editingCourse.event ? () => { const event = editingCourse.event!; setEditingCourse(null); setEditingEvent({ event, date: chinaDate(new Date(event.startAt)) }); } : undefined} event={editingCourse.event} onOverlay={editingCourse.event ? () => { const base = editingCourse.event!; setEditingCourse(null); setEditingEvent({ event: null, date: chinaDate(new Date(base.startAt)), initial: { title: "", location: base.location, notes: "", startAt: base.startAt, endAt: base.endAt, layer: "overlay", parentEventId: base.id, color: base.color, colorOpacity: 25 } }); } : undefined} course={editingCourse.course} saving={busy === "edit"} onSave={saveCourse} onClose={() => { if (!busy) setEditingCourse(null); }} onDeleteOccurrence={editingCourse.event ? () => removeOccurrence(editingCourse.event!.id) : undefined} /> : null}
    {editingEvent ? <EventEditor initial={editingEvent.initial} event={editingEvent.event} date={editingEvent.date} saving={busy === "edit"} onSave={saveOrdinaryEvent} onClose={() => { if (!busy) setEditingEvent(null); }} onDelete={editingEvent.event ? () => removeOccurrence(editingEvent.event!.id) : undefined} /> : null}
    {settingsOpen ? <TimetableSettings truncateTitles={truncateTitles} lookAheadDays={lookAheadDays} onChange={value => setDisplay(previous => ({ ...previous, truncateTitles: value }))} onLookAheadChange={changeLookAhead} onClose={() => setSettingsOpen(false)} /> : null}
  </main>;
}
