import assert from "node:assert/strict";
import test from "node:test";
import { parseMobileReply } from "../src/shared/mobile-assistant.ts";
import type { ScheduleEvent } from "../src/shared/domain.ts";
import { localScheduleReply, mobileScheduleContext } from "../mobile/src/assistant-schedule.ts";

test("mobile chat displays ordinary conversation without requiring a plan", () => {
  const greeting = "你好！今天想聊点什么？";
  assert.deepEqual(parseMobileReply(greeting), { reply: greeting, actions: [], memories: [] });
  assert.equal(parseMobileReply(JSON.stringify(greeting)).reply, greeting);
  const example = '下面是一个示例。\n\n```json\n{"reply":"示例","navigation":"notes"}\n```';
  assert.deepEqual(parseMobileReply(example), { reply: example, actions: [], memories: [] });
});

test("model replies tolerate null optional fields and extra envelope metadata", () => {
  const reply = parseMobileReply(JSON.stringify({
    reply: "你好！", actions: null, memories: null, navigation: null, readNoteIds: null, type: "chat",
  }));
  assert.equal(reply.reply, "你好！");
  assert.deepEqual(reply.actions, []);
  assert.deepEqual(reply.memories, []);
  assert.equal(reply.navigation, undefined);
  assert.equal(reply.readNoteIds, undefined);
});

test("valid fenced schedule proposals still include their validated actions", () => {
  const result = parseMobileReply('```json\n' + JSON.stringify({
    reply: "要保存这个提醒吗？",
    actions: [{
      type: "event.create",
      event: {
        title: "取快递",
        startAt: "2027-01-04T01:30:00.000Z",
        endAt: "2027-01-04T02:00:00.000Z",
        autoDelete: true,
      },
    }],
  }) + '\n```');
  assert.equal(result.actions[0]?.type, "event.create");
  assert.equal(result.actions.length, 1);
});

test("malformed operations never become executable proposals", () => {
  const result = parseMobileReply(JSON.stringify({
    reply: "已完成。",
    actions: [{ type: "note.create", title: "周报", content: "摘要" }, { type: "unknown" }],
    navigation: "notes",
  }));
  assert.deepEqual(result.actions, []);
  assert.equal(result.navigation, undefined);
  assert.match(result.reply, /确认/);
  assert.match(parseMobileReply('{"actions":[{"type":"note.delete"').reply, /确认/);
});

test("mobile schedule uses the device clock and correctly selects the next class", t => {
  const originalZone = process.env.TZ;
  process.env.TZ = "Asia/Shanghai";
  t.after(() => {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  });

  const at = (time: string) => Date.parse(`2026-11-26T${time}:00+08:00`);
  const event = (title: string, start: string, end: string): ScheduleEvent => ({
    id: crypto.randomUUID(), title, location: "", notes: "", tentative: false,
    startAt: new Date(at(start)).toISOString(), endAt: new Date(at(end)).toISOString(),
  });
  const sports = { ...event("体育课", "10:10", "11:50"), location: "田径场2号场地", timetableCourseId: "sports" };
  const math = event("高等数学", "14:00", "15:40");
  const earlier = event("早课", "08:00", "09:40");
  const waiting = { ...event("待安排的提醒", "10:05", "10:35"), reminder: { waiting: true as const } };
  const history = Array.from({ length: 120 }, (_, index) => ({
    ...earlier, id: crypto.randomUUID(),
    startAt: new Date(at("08:00") - 86_400_000 - index * 60_000).toISOString(),
    endAt: new Date(at("09:40") - 86_400_000 - index * 60_000).toISOString(),
  }));
  const events = [...history, math, sports, earlier, waiting];
  const question = "我现在该去干啥";

  const before = mobileScheduleContext(events, question, at("10:01"));
  assert.equal(before.now, "2026-11-26T02:01:00.000Z");
  assert.equal(before.localNow, "2026-11-26 10:01");
  assert.equal(before.weekday, "周四");
  assert.equal(before.nextEventId, sports.id);
  assert.equal(before.events.find(value => value.id === sports.id)?.status, "upcoming");
  assert.equal(before.events.find(value => value.id === earlier.id)?.status, "ended");
  assert.equal(before.events.find(value => value.id === waiting.id)?.status, "waiting");
  assert.equal(localScheduleReply(question, before),
    "现在是周四 10:01。\n接下来是体育课（10:10–11:50，田径场2号场地），还有 9 分钟开始。");
  assert.equal(localScheduleReply("现在几点了？", before), "现在是周四 10:01。");
  assert.equal(localScheduleReply("帮我把体育课改到明天", before), undefined);

  const during = mobileScheduleContext(events, question, at("10:10"));
  assert.deepEqual(during.ongoingEventIds, [sports.id]);
  assert.match(localScheduleReply(question, during) ?? "", /正在进行：体育课/);

  const after = mobileScheduleContext(events, question, at("11:50"));
  assert.deepEqual(after.ongoingEventIds, []);
  assert.equal(after.nextEventId, math.id);
  assert.equal(after.events.find(value => value.id === sports.id)?.status, "ended");
});
