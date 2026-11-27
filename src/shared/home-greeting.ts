import { DAY_MS, dateTime, mondayOf } from "./calendar.ts";
import type { ScheduleEvent } from "./domain.ts";
import { chinaDate } from "./timetable.ts";

type Context = "ordinary" | "finals" | "exams" | "travel" | "milestone" | "deadline" | "rest";
type Period = "morning" | "afternoon" | "evening" | "night";
export const ORDINARY_OPENINGS_BETWEEN_CONTEXT = 2;

const lines: Record<Context, Record<Period, readonly string[]>> = {
  ordinary: {
    morning: ["早上好，今天先做什么？", "新的一天，从哪件事开始？", "早上好，有什么想先记下来？"],
    afternoon: ["下午好，接下来做什么？", "接下来有什么安排？", "留点时间做你想做的事。"],
    evening: ["晚上好，要不要理一理明天？", "今天有什么想留个记录？", "今晚还想做些什么？"],
    night: ["夜深了，有什么想记下来？", "晚些再想的事，可以先记一笔。", "夜深了，要安排一下明天吗？"],
  },
  finals: {
    morning: ["期末这周，今天先从一件事开始。", "早上好，想理一理这周的安排吗？"],
    afternoon: ["期末的安排，可以一件件来。", "下午好，有什么想先理清？"],
    evening: ["晚上好，有没有想留给明天的复习备忘？", "期末这周，留点空当给自己。"],
    night: ["期末的事，可以先记好明天再做。", "夜深了，要记下明天的复习安排吗？"],
  },
  exams: {
    morning: ["这周有考试，今天先复习什么？", "早上好，要看看这周的考试安排吗？"],
    afternoon: ["下午好，接下来要复习什么？", "这周有考试，想先理一理时间吗？"],
    evening: ["这周有考试，要安排一下明天吗？", "晚上好，有什么复习笔记想留下？"],
    night: ["夜深了，要把考试准备记下来吗？", "想好明天复习什么，就先记一笔。"],
  },
  travel: {
    morning: ["旅途早安，今天有什么要记下？", "早上好，想看看今天的行程吗？"],
    afternoon: ["旅途顺利，有什么想记下来？", "下午好，要看看接下来的行程吗？"],
    evening: ["今天路上，有什么想留下？", "晚上好，要看看明天的行程吗？"],
    night: ["旅途晚安，今天有什么值得记一笔？", "夜深了，明天的行程可以先记下来。"],
  },
  milestone: {
    morning: ["早上好，今天有件要紧的事，想先准备什么？", "今天的安排，一件件来。"],
    afternoon: ["下午好，要给今天的重要安排留个备忘吗？", "有什么要紧的细节，可以先记下来。"],
    evening: ["晚上好，今天还有一项重要安排。", "要把待会儿用得上的东西记一下吗？"],
    night: ["夜深了，有什么想留给稍后的自己？", "今天的重要安排，要留个备忘吗？"],
  },
  deadline: {
    morning: ["早上好，今天有个截止点。", "今天要交的东西，想先理一理吗？"],
    afternoon: ["下午好，有件事今天到期。", "还有哪些要收尾的事？"],
    evening: ["今晚有件事需要收尾。", "要把待办的最后几步记下来吗？"],
    night: ["今天有个截止点，可以先记下要做的事。", "夜深了，有什么要紧的事想先记下来？"],
  },
  rest: {
    morning: ["休假日，按自己的节奏开始吧。", "早上好，今天慢慢来。"],
    afternoon: ["下午好，今天可以按自己的节奏来。", "休假中，有什么想随手记下？"],
    evening: ["晚上好，假期里有什么想留个记录？", "把想记的事写下来，明天再想也行。"],
    night: ["休假期间，有什么想先记一笔？", "夜深了，留个备忘就好。"],
  },
};

function getPeriod(hour: number): Period {
  if (hour < 5) return "night";
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

const finals = /期末(?:周|考(?:试|核)?|统考|测验)|考期末|final\s+exams?|finals\b/i;
const exams = /考试|统考|补考|测验/;
const examAdmin = /报名|缴费|准考证|查成绩|成绩查询|安排发布|考场查询/;
const travel = /旅行|度假|出游|自驾游|旅居|[一二两三四五六七八九十\d]+日游|旅游/;
const travelPrep = /计划|准备|攻略|买票|订票|预订|报销|收拾|整理|总结|取消|课程|讲座|考试|管理|概论/;
const milestone = /答辩|面试|毕业典礼|正式比赛|正式演出/;
const milestonePrep = /模拟|准备|彩排|报名|预约|复盘|取消|结果|通知|培训/;
const deadline = /截稿|交稿截止|提交截止|交付截止|报名截止|最后期限/;
const leave = /年假|休假|调休/;
const leaveAdmin = /申请|计划|审批|手续|取消/;
const HOUR_MS = 3_600_000;

export function greetingContext(schedule: readonly ScheduleEvent[], now: number): Context {
  const today = chinaDate(new Date(now));
  const todayStart = dateTime(today);
  const weekStart = dateTime(mondayOf(today));
  const weekEnd = weekStart + 7 * DAY_MS;
  let hasFinals = false;
  let milestoneToday = false;
  let deadlineToday = false;
  let resting = false;
  const examDays = new Set<string>();
  for (const event of schedule) {
    if (event.tentative || event.reminder || event.layer === "overlay") continue;
    const start = Date.parse(event.startAt), end = Date.parse(event.endAt);
    if (!(start < end)) continue;
    const { title } = event;
    const ongoing = start <= now && now < end;
    if (!event.timetableCourseId && ongoing) {
      if (end - start >= 4 * HOUR_MS && travel.test(title) && !travelPrep.test(title)) return "travel";
      if (end - start >= 6 * HOUR_MS && leave.test(title) && !leaveAdmin.test(title)) resting = true;
    }
    if (!event.timetableCourseId && start < todayStart + DAY_MS && end > now) {
      milestoneToday ||= milestone.test(title) && !milestonePrep.test(title);
      deadlineToday ||= deadline.test(title) && !/提醒|延后|取消/.test(title);
    }
    if (end <= weekStart || start >= weekEnd) continue;
    if (event.annotation === "exam") {
      examDays.add(chinaDate(new Date(start)));
      if (/期末/.test(event.annotationNote ?? "")) hasFinals = true;
    }
    if (!examAdmin.test(title)) {
      if (finals.test(title)) hasFinals = true;
      if (exams.test(title)) examDays.add(chinaDate(new Date(start)));
    }
  }
  if (hasFinals) return "finals";
  if (milestoneToday) return "milestone";
  if (deadlineToday) return "deadline";
  if (examDays.size >= 2 || examDays.has(today)) return "exams";
  return resting ? "rest" : "ordinary";
}

function chooseLine(choices: readonly string[], previous: string | null): string {
  const available = choices.filter(line => line !== previous);
  const pool = available.length ? available : choices;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function chooseHomeGreeting(schedule: readonly ScheduleEvent[], now: number, history: {
  line: string | null;
  ordinaryOpenings: number;
}, localHour = new Date(now).getHours()) {
  const context = history.ordinaryOpenings >= ORDINARY_OPENINGS_BETWEEN_CONTEXT
    ? greetingContext(schedule, now)
    : "ordinary";
  return {
    line: chooseLine(lines[context][getPeriod(localHour)], history.line),
    ordinaryOpenings: context === "ordinary"
      ? Math.min(history.ordinaryOpenings + 1, ORDINARY_OPENINGS_BETWEEN_CONTEXT)
      : 0,
  };
}
