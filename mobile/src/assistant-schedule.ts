import type { ScheduleEvent } from "../../src/shared/domain.ts";
import { DAY_MS } from "../../src/shared/calendar.ts";

const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const minuteMs = 60_000;

function localDateTime(timestamp: number) {
  const offset = new Date(timestamp).getTimezoneOffset() * minuteMs;
  return new Date(timestamp - offset).toISOString().slice(0, 16).replace("T", " ");
}

export function mobileScheduleContext(allEvents: ScheduleEvent[], query: string, now: number) {
  const date = new Date(now);
  const localNow = localDateTime(now);
  const weekday = weekdays[date.getDay()];
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const endOfToday = new Date(now).setHours(24, 0, 0, 0);

  const timeline = allEvents.flatMap(event => {
    const start = Date.parse(event.startAt);
    const end = Date.parse(event.endAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
    const status = event.reminder?.waiting ? "waiting"
      : end <= now ? "ended" : start <= now ? "in_progress" : "upcoming";
    return [{ event, start, end, status }];
  }).sort((a, b) => a.start - b.start);

  const ongoing = timeline.filter(entry => entry.status === "in_progress");
  const upcoming = timeline.filter(entry => entry.status === "upcoming");
  const next = upcoming.at(0);
  const named = timeline.filter(({ event }) => event.title.length > 1 && query.includes(event.title))
    .sort((a, b) => Math.abs(a.start - now) - Math.abs(b.start - now)).slice(0, 20);
  const today = timeline.filter(entry => entry.start < endOfToday && entry.end > startOfToday);
  const nearby = timeline.filter(entry => entry.end > now - 7 * DAY_MS && entry.start < now + 35 * DAY_MS);
  const selected = [...new Map([
    ...upcoming.slice(0, 1), ...ongoing, ...named, ...today, ...nearby,
  ].map(entry => [entry.event.id, entry])).values()].slice(0, 120);

  return {
    now: date.toISOString(),
    localNow,
    weekday,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai",
    ongoingEventIds: selected.filter(entry => entry.status === "in_progress").map(({ event }) => event.id),
    nextEventId: next?.event.id ?? null,
    minutesUntilNext: next ? Math.ceil((next.start - now) / minuteMs) : null,
    events: selected.map(({ event, start, end, status }) => ({
      ...event, notes: event.notes.slice(0, 350),
      startLocal: localDateTime(start), endLocal: localDateTime(end), status,
    })),
  };
}

const nowQuestion = /^(?:我)?(?:现在|此刻)(?:应该|该|要)(?:去)?(?:干啥|干什么|做啥|做什么|去哪儿?)$/;
const nextQuestion = /^(?:我(?:的)?)?(?:下一个|下一项)(?:安排|日程)(?:是什么|是啥|几点开始)?$/;
const clockQuestion = /^(?:现在(?:是)?(?:几点(?:钟)?(?:了)?|什么时间)|几点了)$/;

export function localScheduleReply(text: string, context: ReturnType<typeof mobileScheduleContext>) {
  const question = text.trim().replace(/[？?。！!]+$/, "").replace(/^请问[，,\s]*/, "").replace(/[呢呀啊]$/, "");
  const clock = `现在是${context.weekday} ${context.localNow.slice(11)}。`;
  if (clockQuestion.test(question)) return clock;
  const asksNext = nextQuestion.test(question);
  if (!asksNext && !nowQuestion.test(question)) return undefined;

  const date = context.localNow.slice(0, 10);
  const ongoing = context.events.filter(event => event.status === "in_progress");
  const next = context.events.find(event => event.id === context.nextEventId);
  const minutes = context.minutesUntilNext;
  const nextSoon = minutes !== null && minutes <= 60;
  if (!asksNext && !ongoing.length && !nextSoon) return undefined;

  const time = (value: string) => value.slice(0, 10) === date ? value.slice(11) : value;
  const describe = (event: typeof context.events[number]) =>
    `${event.title}（${time(event.startLocal)}–${time(event.endLocal)}${event.location ? `，${event.location}` : ""}）`;
  const lines = [clock];
  if (ongoing.length) lines.push(`正在进行：${ongoing.map(describe).join("、")}。`);
  if (next && (asksNext || nextSoon)) {
    const countdown = nextSoon ? `，还有 ${minutes} 分钟开始` : "";
    lines.push(`接下来是${describe(next)}${countdown}。`);
  } else if (asksNext) lines.push("本机日程里暂无后续安排。");
  return lines.join("\n");
}
