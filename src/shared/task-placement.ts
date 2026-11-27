import type { ScheduleEvent, ScheduleEventInput } from "./domain.ts";
import { shiftDate } from "./calendar.ts";
import { localDay, onDay, parseChineseNumber } from "./quick-intent.ts";

export type RoutineMemory = { title: string; content: string; evidence?: string; at?: string };
type Interval = { start: number; end: number };
const minuteMs = 60_000;
const clockPattern = String.raw`(早上|上午|中午|下午|晚上|夜里)?\s*([零一二两三四五六七八九十\d]{1,3})(?:点(半|一刻|三刻|[零一二两三四五六七八九十\d]{1,3}分)?|[:：](\d{2}))`;
const routineKinds = [
  { pattern: /早饭|早餐/, from: 5 * 60, to: 11 * 60, length: 30 },
  { pattern: /午饭|午餐/, from: 10 * 60, to: 15 * 60, length: 45 },
  { pattern: /午睡|午休/, from: 11 * 60, to: 17 * 60, length: 45 },
  { pattern: /晚饭|晚餐/, from: 16 * 60, to: 23 * 60, length: 45 },
  { pattern: /吃饭/, from: 5 * 60, to: 23 * 60, length: 45 },
];

function routineIntervals(memories: readonly RoutineMemory[], day: string, deviceTime: boolean) {
  const byKind = new Map<RegExp, Interval[]>();
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  const weekend = weekday === 0 || weekday === 6;
  const ordered = [...memories].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  for (const memory of ordered) {
    // Only regular routines with a stated clock time are useful to this planner.
    const text = (memory.evidence || memory.content).normalize("NFKC");
    for (const clause of text.split(/[。！？；，,\r\n]/)) {
      const scope = `${memory.title} ${clause}`;
      if ((/周末|周六|周日|周天/.test(scope) && !weekend) || (/工作日|周一到周五/.test(scope) && weekend)) continue;
      if (/周六/.test(scope) && !/周末|周日|周天/.test(scope) && weekday !== 6) continue;
      if (/周[日天]/.test(scope) && !/周末|周六/.test(scope) && weekday !== 0) continue;
      if (/假如|如果|例如|这次|今天|明天|昨天|可能/.test(clause)) continue;
      const kind = routineKinds.find(value => value.pattern.test(clause)) ?? routineKinds.find(value => value.pattern.test(memory.title));
      if (!kind || byKind.has(kind.pattern)) continue;
      if (/不再|不吃|不午睡|没有午睡|不午休/.test(clause)) {
        byKind.set(kind.pattern, []);
        continue;
      }
      const clockText = clause.replace(/(?:周|星期|礼拜)[一二三四五六日天]/g, " ");
      const matches = [...clockText.matchAll(new RegExp(clockPattern, "g"))];
      const starts = matches.map(([, period, hours, spokenMinute, digitalMinute]) => {
        const hour = parseChineseNumber(hours);
        const minute = digitalMinute ? Number(digitalMinute) : spokenMinute === "半" ? 30 : spokenMinute === "一刻" ? 15 : spokenMinute === "三刻" ? 45 : spokenMinute ? parseChineseNumber(spokenMinute.slice(0, -1)) : 0;
        const normalized = /^(下午|晚上|夜里)$/.test(period ?? "") && hour < 12 ? hour + 12 : hour;
        if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return -1;
        const preferred = normalized * 60 + minute;
        return preferred >= kind.from ? preferred : !period && hour < 12 && preferred + 720 < kind.to ? preferred + 720 : -1;
      }).filter(time => time >= kind.from && time <= kind.to);
      if (!starts.length || (kind.from === 5 * 60 && kind.to === 23 * 60 && !/上午|早上|中午|下午|晚上|夜里|(?:1[3-9]|2[0-3])[:：点]/.test(clause))) continue;
      const from = starts[0];
      const explicitEnd = starts[1] > from && starts[1] - from <= 180 && /到|至|[-–—~]/.test(clause);
      const start = onDay(day, Math.floor(from / 60), from % 60, deviceTime);
      const end = explicitEnd ? onDay(day, Math.floor(starts[1] / 60), starts[1] % 60, deviceTime) : start + kind.length * minuteMs;
      byKind.set(kind.pattern, [{ start, end }]);
    }
  }
  return [...byKind.values()].flat();
}

function taskWindow(notes: string): [number, number] {
  const period = notes.match(/^开始时间暂定(?: · (早上|上午|中午|下午|晚上|夜里))?/)?.[1];
  const windows: Record<string, [number, number]> = { 早上: [7, 10], 上午: [8, 12], 中午: [11, 14], 下午: [13, 18], 晚上: [18, 23], 夜里: [20, 23] };
  return period ? windows[period] : [8, 22];
}

export function placeAssistantTask<T extends ScheduleEventInput>(
  event: T, schedule: readonly ScheduleEventInput[], memories: readonly RoutineMemory[], now: number, deviceTime = false,
): T {
  if (!isFlexibleTask(event)) return event;
  const desired = Date.parse(event.startAt);
  const duration = Date.parse(event.endAt) - desired;
  if (!Number.isFinite(duration) || duration <= 0) return event;
  const day = localDay(desired, deviceTime);
  const [fromHour, untilHour] = taskWindow(event.notes);
  const from = Math.max(onDay(day, fromHour, 0, deviceTime), Math.ceil((now + minuteMs) / minuteMs) * minuteMs);
  const until = onDay(day, untilHour, 0, deviceTime);
  const occupied = [
    ...routineIntervals(memories, day, deviceTime),
    ...schedule.filter(item => !item.reminder?.waiting && (!event.id || item.id !== event.id))
      .map(item => ({ start: Date.parse(item.startAt), end: Date.parse(item.endAt) })),
  ].filter(slot => slot.start < until && slot.end > from).sort((a, b) => a.start - b.start);
  const gaps: Interval[] = [];
  let cursor = from;
  for (const slot of occupied) {
    if (slot.start - cursor >= duration) gaps.push({ start: cursor, end: slot.start });
    cursor = Math.max(cursor, Math.ceil(slot.end / minuteMs) * minuteMs);
  }
  if (until - cursor >= duration) gaps.push({ start: cursor, end: until });
  const preferred = Math.min(Math.max(desired, from), until - duration);
  const candidates = gaps.map(gap => Math.min(Math.max(preferred, gap.start), gap.end - duration));
  const start = candidates.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || b - a)[0];
  if (start === undefined) throw Error(`「${event.title}」在 ${day} 的可安排时段里没有足够的空档，请调整时长或指定其他时段。`);
  return { ...event, startAt: new Date(start).toISOString(), endAt: new Date(start + duration).toISOString() };
}

export function isFlexibleTask(task: ScheduleEventInput) {
  return task.tentative && task.layer !== "overlay" && !task.parentEventId && !task.reminder;
}

export function placeAssistantTasks<T extends ScheduleEventInput>(
  tasks: readonly T[], schedule: readonly ScheduleEvent[], memories: readonly RoutineMemory[], now: number, deviceTime = false,
): T[] {
  const occupied: ScheduleEventInput[] = [...schedule, ...tasks.filter(task => !isFlexibleTask(task))];
  return tasks.map(task => {
    const placed = placeAssistantTask(task, occupied, memories, now, deviceTime);
    if (isFlexibleTask(task)) occupied.push(placed);
    return placed;
  });
}
