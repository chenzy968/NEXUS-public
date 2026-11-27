import assert from "node:assert/strict";
import test from "node:test";
import { scheduleEventSchema, type ScheduleEvent } from "../src/shared/domain.ts";
import { chooseHomeGreeting, greetingContext, ORDINARY_OPENINGS_BETWEEN_CONTEXT } from "../src/shared/home-greeting.ts";

// Friday in the same Shanghai calendar week used by the timetable.
const now = Date.parse("2026-11-20T21:00:00+08:00");
const event = (title: string, start: string, end: string, changes: Partial<ScheduleEvent> = {}) => scheduleEventSchema.parse({
  id: crypto.randomUUID(),
  title,
  startAt: new Date(start).toISOString(),
  endAt: new Date(end).toISOString(),
  ...changes,
});
const finals = event("高数期末考试", "2026-11-22T14:00:00+08:00", "2026-11-22T16:00:00+08:00");
const journey = event("杭州旅行", "2026-11-19T09:00:00+08:00", "2026-11-21T21:00:00+08:00");

test("time changes the greeting pool and reopening avoids the previous line", () => {
  const first = { line: null, ordinaryOpenings: ORDINARY_OPENINGS_BETWEEN_CONTEXT };
  const morning = chooseHomeGreeting([], now, first, 8);
  const evening = chooseHomeGreeting([], now, first, 21);
  assert.notEqual(morning.line, evening.line);
  assert.notEqual(chooseHomeGreeting([], now, morning, 8).line, morning.line);
});

test("finals match the current Shanghai week and an exam marker alone stays generic", () => {
  assert.equal(greetingContext([finals], now), "finals");
  assert.equal(greetingContext([finals], Date.parse("2026-11-23T00:00:00+08:00")), "ordinary");
  const exam = { ...finals, title: "大学英语", annotation: "exam" } as const;
  assert.equal(greetingContext([exam], now), "ordinary");
  const second = event("大学英语补考", "2026-11-21T14:00:00+08:00", "2026-11-21T16:00:00+08:00");
  assert.equal(greetingContext([exam, second], now), "exams");
  assert.equal(greetingContext([{ ...exam, annotationNote: "期末" }], now), "finals");
  assert.equal(greetingContext([{ ...finals, title: "期末考试报名" }], now), "ordinary");
});

test("active travel gets a contextual greeting and preparation or past travel does not", () => {
  assert.equal(greetingContext([finals, journey], now), "travel");
  assert.equal(greetingContext([journey], Date.parse(journey.endAt)), "ordinary");
  assert.equal(greetingContext([{ ...journey, title: "准备杭州旅行" }], now), "ordinary");
  assert.equal(greetingContext([{ ...journey, tentative: true }], now), "ordinary");
  assert.equal(greetingContext([{ ...journey, startAt: "2026-11-21T01:00:00.000Z" }], now), "ordinary");
  assert.equal(greetingContext([{ ...journey, startAt: "2026-11-20T12:30:00.000Z", endAt: "2026-11-20T13:30:00.000Z" }], now), "ordinary");
});

test("only an explicit significant event, deadline or current break changes the greeting context", () => {
  const upcoming = event("毕业答辩", "2026-11-20T21:30:00+08:00", "2026-11-20T22:00:00+08:00");
  assert.equal(greetingContext([upcoming], now), "milestone");
  assert.equal(greetingContext([{ ...upcoming, title: "模拟面试" }], now), "ordinary");
  assert.equal(greetingContext([{ ...upcoming, title: "报告提交截止" }], now), "deadline");
  assert.equal(greetingContext([{ ...upcoming, title: "顺路买菜" }], now), "ordinary");
  assert.equal(greetingContext([{ ...journey, title: "休假" }], now), "rest");
  assert.equal(greetingContext([{ ...journey, title: "休假申请" }], now), "ordinary");
});

test("a continuing context leaves two ordinary openings between contextual greetings", () => {
  let history = { line: null as string | null, ordinaryOpenings: ORDINARY_OPENINGS_BETWEEN_CONTEXT };
  const gaps: number[] = [];
  for (let opening = 0; opening < 5; opening++) {
    const current = chooseHomeGreeting([journey], now, history, 8);
    assert.notEqual(current.line, history.line);
    gaps.push(current.ordinaryOpenings);
    history = current;
  }
  assert.deepEqual(gaps, [0, 1, 2, 0, 1]);
});
