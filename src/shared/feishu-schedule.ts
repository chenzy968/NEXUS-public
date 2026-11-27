import { dateTime, mondayOf, shiftDate } from "./calendar.ts";
import type { ScheduleEventInput } from "./domain.ts";
import { parseChineseNumber } from "./quick-intent.ts";
import { chinaDate } from "./timetable.ts";

const dayPattern = /今天|明天|后天|今晚|今早|明早|明晚|(?:本|这|下)?(?:周|星期)[一二三四五六日天]|(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]|\d{4}-\d{1,2}-\d{1,2}/;
const clockPattern = /^(上午|下午|中午|早上|晚上|晚间|晚|早)?\s*([零一二两三四五六七八九十\d]{1,3})(?:\s*:\s*(\d{2})(?!\d)|\s*[点时](?:(半|一刻|三刻)|([零一二两三四五六七八九十\d]{1,3})\s*分|(\d{2})(?!\d))?)/;
const work = /会议|开会|例会|周会|早会|晚会|晨会|评审|对齐|面试|复盘|培训|演示|验收|答辩|值班|交接|彩排|截止|提交|交付|上线|发布会|宣讲|面谈|讨论会|汇报|访谈|拜访|汇审|碰头|联调/;
const uncertain = /[?？]|能否|能不能|可否|合适吗|可以吗|方便吗|几点|暂定|拟定|预计|待定|可能|如果|或者|或是|取消|延期|推迟|改期|改到|变更|原定|提前至|原计划|另行|择日|建议|每周|每天|每月|我(?:个人|今天|明天|后天|今晚|今早|明早|明晚|下周|本周|这周)/;

function dayOf(text: string, today: string): string | null {
  if (/^(今天|今晚|今早)$/.test(text)) return today;
  if (/^(明天|明早|明晚|后天)$/.test(text)) return shiftDate(today, text === "后天" ? 2 : 1);
  if (/周|星期/.test(text)) {
    const offset = "一二三四五六日天".indexOf(text.at(-1)!);
    return shiftDate(mondayOf(today), Math.min(offset, 6) + (text.startsWith("下") ? 7 : 0));
  }
  const parts = text.match(/\d+/g) ?? [];
  const [year, month, day] = parts.length === 2 ? [today.slice(0, 4), ...parts] : parts;
  if (!year || !month || !day) return null;
  const iso = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const date = dateTime(iso);
  return Number.isFinite(date) && chinaDate(new Date(date)) === iso ? iso : null;
}

function clock(text: string, inherited = "") {
  const found = text.match(clockPattern);
  if (!found) return null;
  const period = found[1] ?? inherited;
  let hour = parseChineseNumber(found[2]);
  const minute = found[4] ? { 半: 30, 一刻: 15, 三刻: 45 }[found[4]]! : parseChineseNumber(found[3] ?? found[5] ?? found[6] ?? "0");
  if (/下午|晚/.test(period) && hour < 12) hour += 12;
  if (period === "中午" && hour < 11) hour += 12;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { minutes: hour * 60 + minute, length: found[0].length, period };
}

/** Only deterministic work notices with an explicit day and clock time become appointments. */
export function feishuScheduleFromText(raw: string, sentAt: number, now: number): ScheduleEventInput | null {
  if (raw.length > 4000 || !Number.isFinite(new Date(sentAt).getTime())) return null;
  const text = raw.normalize("NFKC").replace(/@_user_\d+\s*/g, "").replace(/https?:\/\/\S+/g, "").trim();
  if (uncertain.test(text) || !work.test(text)) return null;
  const dateMatch = text.match(dayPattern);
  if (!dateMatch) return null;
  const day = dayOf(dateMatch[0], chinaDate(new Date(sentAt)));
  if (!day) return null;
  let offset = dateMatch.index! + dateMatch[0].length;
  const inherited = /晚/.test(dateMatch[0]) ? "晚上" : /早/.test(dateMatch[0]) ? "早上" : "";
  const beforeClock = /^\s*[,、: ]?\s*/.exec(text.slice(offset))![0];
  offset += beforeClock.length;
  const start = clock(text.slice(offset), inherited);
  if (!start) return null;
  offset += start.length;
  const separator = /^\s*(?:至|到|[-~—–])\s*/.exec(text.slice(offset));
  const end = separator ? clock(text.slice(offset + separator[0].length), start.period) : null;
  if (end && end.minutes <= start.minutes) return null;
  if (separator && !end && !/^\s*到[^零一二两三四五六七八九十\d]{2}/.test(text.slice(offset))) return null;
  if (end) offset += separator![0].length + end.length;

  let description = `${text.slice(0, dateMatch.index)} ${text.slice(offset)}`.trim();
  const duration = /[，,\s]*(?:持续|时长)\s*(半|[零一二两三四五六七八九十\d]{1,3})\s*(?:个\s*)?(小时|分钟)/.exec(description);
  if (duration) description = description.replace(duration[0], "");
  if (dayPattern.test(description) || /\d{1,2}\s*:\s*\d{2}|[零一二两三四五六七八九十\d]{1,3}点/.test(description)) return null;
  const allocated = end ? end.minutes - start.minutes : duration
    ? (duration[1] === "半" ? .5 : parseChineseNumber(duration[1])) * (duration[2] === "小时" ? 60 : 1) : 30;
  if (!Number.isInteger(allocated) || allocated < 1 || allocated > 720) return null;
  const startAt = dateTime(day) + start.minutes * 60_000;
  if (startAt <= now) return null;

  const title = description.replace(/^\s*[【\[]?(?:会议通知|日程通知|工作通知|通知)[】\]]?\s*[:：]?\s*/, "")
    .replace(/^[\s,，、:：]+|[\s,，。！!；;]+$/g, "").replace(/\s+/g, " ");
  if (!title || title.length > 160 || !work.test(title)) return null;
  return { title, location: "", notes: !duration && !end ? "默认时长 30 分钟" : "",
    startAt: new Date(startAt).toISOString(), endAt: new Date(startAt + allocated * 60_000).toISOString(), autoDelete: true, layer: "base", source: "assistant" };
}
