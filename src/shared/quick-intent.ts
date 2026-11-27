import type { ScheduleEventInput } from "./domain.ts";
import { chinaDate } from "./timetable.ts";
import { dateTime, mondayOf, shiftDate } from "./calendar.ts";
import { assistantPages } from "./assistant.ts";

const number = (input: string): number => {
  const value = input.replaceAll("两", "二");
  return /^\d+$/.test(value)
    ? Number(value)
    : value === "十"
      ? 10
      : value.includes("十")
        ? (value.split("十")[0]
            ? "零一二三四五六七八九".indexOf(value.split("十")[0])
            : 1) *
            10 +
          (value.split("十")[1]
            ? "零一二三四五六七八九".indexOf(value.split("十")[1])
            : 0)
        : "零一二三四五六七八九".indexOf(value);
};
export { number as parseChineseNumber };

const durationSuffix = /[，,\s]*(?:持续|时长)\s*(半|[零一二两三四五六七八九十\d]{1,3})\s*(?:个\s*)?(小时|分钟)[。！!]?$/;
const weekendDays = "周末|(?:周|星期|礼拜)六\\s*(?:[、，,和及与]|以及|到|至)?\\s*(?:周|星期|礼拜)?[日天]";
const weekendDate = new RegExp(`^(本|这(?:个)?|下(?:个)?)?(?:${weekendDays})\\s*(?:两天|每天)?\\s*[，,]?\\s*(.*)$`);
const daypartHours = { 早上: 8, 上午: 10, 中午: 12, 下午: 14, 晚上: 19, 夜里: 21 };

export function localDay(now: number, deviceTime: boolean) {
  const date = new Date(now);
  return deviceTime ? new Date(now - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : chinaDate(date);
}

export function onDay(day: string, hour: number, minute: number, deviceTime: boolean) {
  return deviceTime ? +new Date(`${day}T00:00:00`).setHours(hour, minute, 0, 0) : dateTime(day) + hour * 3_600_000 + minute * 60_000;
}

export function quickWeekendSchedule(text: string, now = Date.now(), deviceTime = false): ScheduleEventInput[] | null {
  if (!canDirectlyAddSchedule(text)) return null;
  const request = text.trim().replace(/^(?:请?帮我|请|麻烦你?)\s*/, "")
    .replace(/^(?:添加(?:两条|一个)?日程|安排一下|安排)\s*[:：]?\s*/, "")
    .replace(/^(?:我\s*)?(?:在\s*)?/, "");
  const match = weekendDate.exec(request);
  if (!match) return null;
  const [, week, phrase] = match;
  const activity = phrase.replace(/^我?\s*(?:两天|每天|都)?\s*/, "").trim();
  const duration = activity.match(durationSuffix);
  const minutes = duration ? (duration[1] === "半" ? .5 : number(duration[1])) * (duration[2] === "小时" ? 60 : 1) : 30;
  const timeAndTitle = (duration ? activity.slice(0, duration.index) : activity).match(
    /^(早上|上午|中午|下午|晚上|夜里)?\s*(?:([零一二两三四五六七八九十\d]{1,3})(?:点|[:：])(?:(半|一刻|三刻)|([零一二两三四五六七八九十\d]{1,3})(?:分)?)?)?\s*(.+)$/,
  );
  if (!timeAndTitle) return null;
  const [, period, spokenHour, fraction, spokenMinute, task] = timeAndTitle;
  const title = task.replace(/^我?\s*(?:两天|每天|都)?\s*(?:需要|我要去|我要|我打算|要去|要|打算|计划|去)?\s*/, "")
    .replace(/[。！!]$/, "").trim();
  if (!title || title.length > 160 || !Number.isInteger(minutes) || minutes < 1 || minutes > 720 ||
    /[，,、；;。]|提醒|保留|待定|另找|在|地点|持续|时长|星期|周[一二三四五六日天末]|[点:：]|\d+\s*(小时|分钟)/.test(title)) return null;
  let hour = spokenHour ? number(spokenHour) : daypartHours[period as keyof typeof daypartHours] ?? 10;
  if (spokenHour && ((["下午", "晚上", "夜里"].includes(period) && hour < 12) || (period === "中午" && hour < 11))) hour += 12;
  const minute = fraction === "半" ? 30 : fraction === "一刻" ? 15 : fraction === "三刻" ? 45 : spokenMinute ? number(spokenMinute) : 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;

  const monday = mondayOf(localDay(now, deviceTime));
  const makeEvents = (offset: number) => [5, 6].flatMap(dayIndex => {
    const day = shiftDate(monday, dayIndex + offset);
    const preferred = onDay(day, hour, minute, deviceTime);
    const start = spokenHour || period ? preferred : Math.max(preferred, Math.ceil((now + 60_000) / 1_800_000) * 1_800_000);
    const end = start + minutes * 60_000;
    if (start <= now || end > onDay(shiftDate(day, 1), 0, 0, deviceTime)) return [];
    return [{
      title, location: "", notes: `${spokenHour ? "" : `开始时间暂定 · ${period ? `${period} · ` : ""}`}${duration ? `时长 ${minutes} 分钟` : "默认 30 分钟"}\n原话：${text}`,
      startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString(), tentative: !spokenHour, autoDelete: true, layer: "base" as const,
    }];
  });
  // A bare weekend means the next pair of still-available Saturday and Sunday slots.
  const events = makeEvents(week?.startsWith("下") ? 7 : 0);
  const selected = week || events.length === 2 ? events : makeEvents(7);
  return selected.length ? selected : null;
}

export function quickDayTask(text: string, now = Date.now(), deviceTime = false): ScheduleEventInput | null {
  if (!canDirectlyAddSchedule(text)) return null;
  const normalized = text.trim().replace(/^(?:请?帮我|请|麻烦你?)\s*/, "")
    .replace(/^(?:添加(?:一条|一个)?日程|安排一下|安排)\s*[:：]?\s*/, "").replace(/^(?:我\s*)?(?:在\s*)?/, "");
  const match = /^(今天|明天|后天|(?:(?:本|这(?:个)?|下(?:个)?))?(?:周|星期|礼拜)[一二三四五六日天])\s*(早上|上午|中午|下午|晚上|夜里)?\s*(.*)$/.exec(normalized);
  if (!match) return null;
  const [, dayText, period, activity] = match;
  const duration = activity.match(durationSuffix);
  const minutes = duration ? (duration[1] === "半" ? .5 : number(duration[1])) * (duration[2] === "小时" ? 60 : 1) : 30;
  const title = (duration ? activity.slice(0, duration.index) : activity).replace(/^我?\s*(?:需要|要去|要|打算|计划|去)?\s*/, "").replace(/[。！!]$/, "").trim();
  if (!title || title.length > 160 || !Number.isInteger(minutes) || minutes < 1 || minutes > 720 ||
    /[，,、；;。]|提醒|保留|待定|地点|持续|时长|星期|周[一二三四五六日天末]|两天|每天|[点:：]|\d+\s*(小时|分钟)|^(?:在|[日天])/.test(title)) return null;
  const today = localDay(now, deviceTime);
  const relative = /^(今天|明天|后天)$/.test(dayText);
  const offset = relative ? -1 : "一二三四五六日天".indexOf(dayText.at(-1)!);
  const day = offset < 0 ? shiftDate(today, dayText === "明天" ? 1 : dayText === "后天" ? 2 : 0) :
    shiftDate(mondayOf(today), Math.min(6, offset) + (dayText.startsWith("下") ? 7 : 0));
  const target = offset >= 0 && day < today && /^(?:周|星期|礼拜)/.test(dayText) ? shiftDate(day, 7) : day;
  const start = onDay(target, daypartHours[period as keyof typeof daypartHours] ?? 16, 0, deviceTime);
  const end = start + minutes * 60_000;
  return { title, location: "", notes: `开始时间暂定 · ${period ? `${period} · ` : ""}${duration ? `时长 ${minutes} 分钟` : "默认 30 分钟"}\n原话：${text}`,
    startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString(), tentative: true, autoDelete: true, layer: "base" };
}

export function canDirectlyAddSchedule(text: string) {
  const request = text.trim().replace(/^(?:请?帮我|请|麻烦你?|给我)\s*/, "");
  if (/[?？\n]|(?:假如|如果|比如|例如|能不能|行不行|可以吗|怎么样|什么时候|是什么|做什么|要多久|哪一天|哪天|几点好|或者|要么|还是|是否|怎么|如何|不要|不用|不想|取消|删除|修改|改到|推迟|提前|挪到|查一下|记笔记|每周|每个周末|然后|并且)|(?:周|星期|礼拜)六\s*或\s*(?:周|星期|礼拜)?[日天]|[吗么嘛][。！!]*$/.test(request)) return false;
  const create = /^(?:提醒我|安排(?:一下)?(?!了|过|什么|哪些)|添加.{0,120}(?:日程|提醒)|加上|加个|设(?:置|个)?提醒|把.{1,120}(?:加进|加到|写进|放进)日程)/;
  const dated = /^(?:我\s*)?(?:在\s*)?(?:今[天早晚]|明[天早晚]|后天|(?:本|这(?:个)?|下(?:个)?)?(?:周末|(?:周|星期|礼拜)[一二三四五六日天])|\d{1,2}月\d{1,2}[日号])/;
  return create.test(request) || dated.test(request) && /(?:要|打算|计划|提醒我|去|做|开会|取|参加|复习|写|交|提交|预约)/.test(request);
}

/** A small, explicit shortcut. Ambiguous dates, repeats and questions go to the model. */
export function quickSchedule(
  text: string,
  now = Date.now(),
): ScheduleEventInput | null {
  if (
    /每|周|星期|[?？]|比如|假如|如果|怎么|如何|取消|删除|修改|改到|查|看看|记录|笔记|记住/.test(
      text,
    )
  )
    return null;
  const match = text
    .trim()
    .match(
      /^(?:请帮我|帮我|请|我|安排一下|安排|添加日程|日程[:：]?)?\s*(提醒我)?\s*(今天|明天|后天|今晚)\s*(上午|早上|中午|下午|晚上|夜里)?\s*([零一二两三四五六七八九十\d]{1,3})(?:点|[:：])(?:(半|一刻|三刻)|([零一二两三四五六七八九十\d]{1,3})(?:分)?)?\s*(提醒我)?\s*(.+)$/,
    );
  if (!match) return null;
  const [, remindBefore, date, period, spokenHour, fraction, spokenMinute, remindAfter, activity] = match;
  let hour = number(spokenHour);
  const minute =
    fraction === "半"
      ? 30
      : fraction === "一刻"
        ? 15
        : fraction === "三刻"
          ? 45
          : spokenMinute
            ? number(spokenMinute)
            : 0;
  if ((date === "今晚" || ["下午", "晚上", "夜里"].includes(period)) && hour < 12) hour += 12;
  if (period === "中午" && hour < 11) hour += 12;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  const duration = activity.match(durationSuffix);
  const minutes = duration
    ? (duration[1] === "半" ? 0.5 : number(duration[1])) * (duration[2] === "小时" ? 60 : 1)
    : 30;
  const title = (duration ? activity.slice(0, duration.index) : activity)
    .replace(/^(?:要去|要|去|打算)\s*/, "").replace(/[。！!]$/, "").trim();
  if (
    !title ||
    title.length > 160 || !Number.isInteger(minutes) || minutes < 1 || minutes > 720 ||
    /\d+\s*(小时|分钟)|到.*点|至.*点|持续|然后|并且|和.*(?:点|[:：])|课|考试/.test(
      title,
    )
  )
    return null;
  const day = shiftDate(
    chinaDate(new Date(now)),
    date === "明天" ? 1 : date === "后天" ? 2 : 0,
  );
  const start = dateTime(day) + hour * 3_600_000 + minute * 60_000;
  if (start <= now) return null;
  return {
    title,
    location: "",
    notes: `${duration ? `时长 ${minutes} 分钟` : "默认 30 分钟"}\n原话：${text}`,
    startAt: new Date(start).toISOString(),
    endAt: new Date(start + minutes * 60000).toISOString(),
    autoDelete: true,
    layer: "base",
    ...((remindBefore || remindAfter) && { reminder: {} }),
  };
}

export function quickWorkspaceNavigation(text: string) {
  const match = text.trim().match(/^(?:请帮我|帮我|请)?\s*(?:打开|切换到|进入)\s*(.+?)[。！!]?$/);
  if (!match) return null;
  const name = match[1].trim().toLowerCase().replace(/\s+/g, "");
  if (name === "课表") return "schedule";
  return (Object.keys(assistantPages) as (keyof typeof assistantPages)[]).find(view =>
    assistantPages[view].toLowerCase().replace(/\s+/g, "") === name
  ) ?? null;
}

/** Common daypart requests work locally. The planner picks the actual slot. */
export function quickFlexibleReminder(text: string, now = Date.now()): ScheduleEventInput | null {
  const request = text.trim().match(/^(?:请帮我|帮我|请|我)?\s*(?:(今天|明天|后天)\s*(早上|上午|中午|下午|晚上)|([今明])([早晚]))\s*提醒我[，,:：\s]*(.+)$/);
  if (!request) return null;
  const [, date, daypart, shortDate, shortDaypart, activity] = request;
  const title = activity.replace(/[。！!]$/, "").trim();
  if (!title || title.length > 160 || /[?？]|例如|比如|假如|如果|然后|并且|持续|保留/.test(title)) return null;
  const period = daypart ?? (shortDaypart === "早" ? "早上" : "晚上");
  const [from, preferred, until] = {
    早上: [7, 8, 10], 上午: [8, 9, 12], 中午: [11, 12, 14],
    下午: [13, 14, 18], 晚上: [18, 19, 23],
  }[period]!;
  const dayOffset = date === "后天" ? 2 : date === "明天" || shortDate === "明" ? 1 : 0;
  const day = shiftDate(chinaDate(new Date(now)), dayOffset);
  const midnight = dateTime(day), hour = 3_600_000;
  const start = Math.min(midnight + until * hour - 30 * 60_000, Math.max(midnight + preferred * hour, Math.ceil(now / 60_000) * 60_000));
  return {
    title, location: "", notes: `原话：${text}`, autoDelete: true, layer: "base",
    startAt: new Date(start).toISOString(),
    endAt: new Date(start + 30 * 60_000).toISOString(),
    reminder: { window: {
      startAt: new Date(midnight + from * hour).toISOString(),
      endAt: new Date(midnight + until * hour).toISOString(),
      minutes: 30,
    } },
  };
}
