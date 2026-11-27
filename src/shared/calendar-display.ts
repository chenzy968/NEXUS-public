import { dateTime, mondayOf, shiftDate } from "./calendar.ts";

export interface CalendarDisplay { truncateTitles: boolean; lookAheadDays: number }
export function calendarDisplay(value: unknown): CalendarDisplay {
  const saved = value && typeof value === "object" ? value as Partial<CalendarDisplay> : {};
  return {
    truncateTitles: saved.truncateTitles !== false,
    lookAheadDays: Number.isInteger(saved.lookAheadDays) && saved.lookAheadDays! >= 0 && saved.lookAheadDays! <= 6 ? saved.lookAheadDays! : 0
  };
}
/** Only replace elapsed days when there is room for the full look-ahead. */
export function calendarLookAhead(today: string, requestedDays: number): number {
  return shiftDate(mondayOf(today), requestedDays) <= today ? requestedDays : 0;
}
export function calendarWindowDays(weekStart: string, lookAheadDays: number) {
  const start = shiftDate(weekStart, lookAheadDays);
  return Array.from({ length: 7 }, (_, index) => {
    const date = shiftDate(start, index);
    return { date, index, weekday: new Date(dateTime(date) + 8 * 3_600_000).getUTCDay() || 7, nextWeek: mondayOf(date) !== weekStart };
  });
}
export function calendarAxisIndex(dates: string[], today: string, selected: string | null): number | null {
  const selectedIndex = selected ? dates.indexOf(selected) : -1;
  if (selectedIndex >= 0) return selectedIndex;
  const todayIndex = dates.indexOf(today);
  return todayIndex >= 0 ? todayIndex : null;
}
export interface CalendarAxisNode { time: string; starts: number; ends: number }
export function calendarAxisNodes(items: { start: string; end: string }[]): CalendarAxisNode[] {
  const nodes = new Map<string, CalendarAxisNode>();
  for (const item of items) for (const [time, key] of [[item.start, "starts"], [item.end, "ends"]] as const) {
    const node = nodes.get(time) ?? { time, starts: 0, ends: 0 };
    node[key]++; nodes.set(time, node);
  }
  return [...nodes.values()].sort((a, b) => a.time.localeCompare(b.time));
}
/** Labels can separate slightly while their circles stay at the true time positions. */
export function calendarAxisLabels(positions: number[], height: number, gap = 14): number[] {
  if (!positions.length) return [];
  const availableGap = Math.min(gap, Math.max(0, (height - 18) / Math.max(1, positions.length - 1)));
  const labels = positions.map((value, index) => Math.max(9 + index * availableGap, value));
  for (let index = 1; index < labels.length; index++) labels[index] = Math.max(labels[index], labels[index - 1] + availableGap);
  labels[labels.length - 1] = Math.min(labels.at(-1)!, height - 9);
  for (let index = labels.length - 2; index >= 0; index--) labels[index] = Math.min(labels[index], labels[index + 1] - availableGap);
  return labels;
}

