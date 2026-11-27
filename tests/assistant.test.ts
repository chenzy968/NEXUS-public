import test from "node:test";
import assert from "node:assert/strict";
import {
  assistantActionSchema,
  assistantPlanSchema,
  mayRunImmediately,
  parseModelJson,
} from "../src/shared/assistant.ts";
import { canDirectlyAddSchedule, quickDayTask, quickFlexibleReminder, quickSchedule, quickWeekendSchedule, quickWorkspaceNavigation } from "../src/shared/quick-intent.ts";
import { placeAssistantTask } from "../src/shared/task-placement.ts";
import { scheduleEventSchema } from "../src/shared/domain.ts";
import { arrangeReminders, dueReminders, portableScheduleEvent } from "../src/shared/reminders.ts";
import { expiredOneTimeEvents } from "../src/shared/schedule-layers.ts";
import { encodeWav, validateRecording } from "../src/shared/voice.ts";
import { parseStudioView } from "../src/shared/bridge.ts";

const now = Date.parse("2026-11-15T08:00:00+08:00");
test("parses tomorrow's spoken 9:30 in Shanghai as a 30-minute expiring one-off", () => {
  const event = quickSchedule("我明天九点半要出去拿快递", now)!;
  assert.equal(event.startAt, "2026-11-16T01:30:00.000Z");
  assert.equal(event.endAt, "2026-11-16T02:00:00.000Z");
  assert.equal(event.title, "出去拿快递");
  assert.equal(event.autoDelete, true);
  assert.match(event.notes, /原话/);
  assert.equal(
    quickSchedule("明天下午两点十五去取书", now)?.startAt,
    "2026-11-16T06:15:00.000Z",
  );
  assert.equal(
    quickSchedule("后天21:05复习", now)?.startAt,
    "2026-11-17T13:05:00.000Z",
  );
});
test("does not shortcut questions, examples, repeats or course changes", () => {
  for (const input of [
    "比如我明天九点半要拿快递",
    "我明天九点半拿快递？",
    "我每周一九点半拿快递",
    "明天九点半上课",
    "今天七点拿快递",
    "明天二十五点出门",
  ]) {
    assert.equal(quickSchedule(input, now), null, input);
  }
});

test("weekend instructions create both days while preserving explicit times and the chosen week", () => {
  const thursday = Date.parse("2026-11-26T13:00:00+08:00");
  for (const text of ["周末我要去做ppt", "周六日我要做PPT", "周六和周日都做PPT", "这个周末两天都要做PPT", "我在周末要做PPT"]) {
    const events = quickWeekendSchedule(text, thursday);
    assert.deepEqual(events?.map(event => event.startAt), ["2026-11-28T02:00:00.000Z", "2026-11-29T02:00:00.000Z"], text);
    assert.ok(events?.every(event => event.title.toLowerCase() === "做ppt" && event.location === "" && event.tentative), text);
  }
  const next = quickWeekendSchedule("下周末下午两点半做PPT，持续一小时", thursday);
  assert.deepEqual(next?.map(event => [event.startAt, event.endAt]), [
    ["2026-12-05T06:30:00.000Z", "2026-12-05T07:30:00.000Z"],
    ["2026-12-06T06:30:00.000Z", "2026-12-06T07:30:00.000Z"],
  ]);
  assert.equal(next?.[0].tentative, false);
  const saturday = Date.parse("2026-11-28T11:06:00+08:00");
  assert.deepEqual(quickWeekendSchedule("周末我要做PPT", saturday)?.map(event => event.startAt), [
    "2026-11-28T03:30:00.000Z", "2026-11-29T02:00:00.000Z",
  ]);
});

test("ambiguous dates, questions, recurrences and changes do not authorize direct creation", () => {
  for (const text of ["周六或者周日我要做PPT", "周六或周日做PPT", "每周末我要去做PPT", "周末做PPT怎么样", "我不要安排周末做PPT", "周末做PPT的安排是什么", "把周末的PPT改到下周"])
    assert.equal(canDirectlyAddSchedule(text), false, text);
  assert.equal(canDirectlyAddSchedule("明天九点半提醒我取快递"), true);
  assert.equal(canDirectlyAddSchedule("帮我把明晚的聚会放进日程"), true);
  assert.equal(canDirectlyAddSchedule("帮我添加明天九点的开会日程"), true);
});

test("flexible tasks respect actual calendar gaps and established meal or nap times", () => {
  const friday = Date.parse("2026-11-27T10:00:00+08:00");
  const sample = quickDayTask("周六需要做PPT，持续一小时", friday)!;
  const at = (clock: string) => new Date(`2026-11-28T${clock}:00+08:00`).toISOString();
  const busy = (title: string, from: string, to: string) => ({ title, location: "", notes: "", startAt: at(from), endAt: at(to) });
  const schedule = [busy("网课", "08:00", "10:00"), busy("和朋友出门", "15:00", "16:00")];
  assert.equal(sample.title, "做PPT");
  const withoutRoutine = placeAssistantTask(sample, schedule, [], friday);
  assert.deepEqual([withoutRoutine.startAt, withoutRoutine.endAt], [at("16:00"), at("17:00")]);
  const withRoutine = placeAssistantTask(sample, schedule, [{ title: "周六晚饭", content: "周六四点半到五点半吃晚饭" }], friday);
  assert.deepEqual([withRoutine.startAt, withRoutine.endAt], [at("17:30"), at("18:30")]);
  const lunchtime = quickDayTask("周六中午需要做PPT", friday)!;
  const aroundLunch = placeAssistantTask(lunchtime, schedule, [
    { title: "午饭", content: "每天十二点吃午饭" },
    { title: "午睡", content: "午睡时间是十二点四十五分到下午一点半" },
  ], friday);
  assert.equal(aroundLunch.startAt, at("11:30"));
  assert.equal(aroundLunch.endAt, at("12:00"));
  assert.deepEqual(placeAssistantTask({ ...sample, tentative: false }, schedule, [], friday), { ...sample, tentative: false });
  assert.throws(() => placeAssistantTask(lunchtime, [busy("活动", "11:00", "14:00")], [], friday), /没有足够的空档/);
  assert.equal(quickDayTask("周六下午四点做PPT", friday), null);
  assert.equal(quickDayTask("今天需要做PPT", friday)?.startAt, "2026-11-27T08:00:00.000Z");
  assert.equal(quickDayTask("明天需要做PPT", friday)?.startAt, at("16:00"));
  assert.equal(quickDayTask("后天需要做PPT", friday)?.startAt, "2026-11-29T08:00:00.000Z");
});
test("an evening reminder moves to 20:00 when a 19:00 fixed event is added", () => {
  const flexible = quickFlexibleReminder("今晚提醒我要处理一下关于医保的事情", now)!;
  const fixed = quickSchedule("我今晚七点要去参加一个社团活动，持续一小时", now)!;
  const event = scheduleEventSchema.parse({ ...flexible, id: "00000000-0000-4000-8000-000000000001" });
  const meeting = scheduleEventSchema.parse({ ...fixed, id: "00000000-0000-4000-8000-000000000002" });
  assert.equal(event.startAt, "2026-11-15T11:00:00.000Z");
  assert.equal(meeting.startAt, event.startAt);
  assert.equal(meeting.endAt, "2026-11-15T12:00:00.000Z");
  const result = arrangeReminders([event, meeting], now);
  assert.equal(result.changes.get(event.id)?.startAt, meeting.endAt);
  assert.equal(result.changes.get(event.id)?.endAt, "2026-11-15T12:30:00.000Z");
  assert.deepEqual(result.events[1], meeting);
  assert.deepEqual(dueReminders(result.events, Date.parse(meeting.startAt)), []);
  assert.equal(dueReminders(result.events, Date.parse(meeting.endAt))[0].id, event.id);
});
test("a full reminder window stays pending until a slot opens, without expiring at its original time", () => {
  const event = scheduleEventSchema.parse({
    ...quickFlexibleReminder("今晚提醒我发材料", now)!,
    id: "00000000-0000-4000-8000-000000000001",
  });
  const full = scheduleEventSchema.parse({
    id: "00000000-0000-4000-8000-000000000002",
    title: "晚间安排",
    startAt: event.reminder!.window!.startAt,
    endAt: event.reminder!.window!.endAt,
  });
  const waiting = arrangeReminders([event, full], now).events[0];
  assert.equal(waiting.reminder?.waiting, true);
  const evening = Date.parse("2026-11-15T21:00:00+08:00");
  assert.deepEqual(dueReminders([waiting], Date.parse(waiting.startAt)), []);
  assert.deepEqual(expiredOneTimeEvents([waiting], evening), []);
  const wire = portableScheduleEvent(waiting);
  assert.equal("reminder" in wire, false);
  assert.equal(wire.autoDelete, false);
  const arranged = arrangeReminders([waiting], evening).events[0];
  assert.equal(arranged.reminder?.waiting, undefined);
  assert.equal(arranged.startAt, new Date(evening).toISOString());
  const delivered = { ...arranged, reminder: { ...arranged.reminder, deliveredAt: new Date(evening).toISOString() } };
  assert.deepEqual(dueReminders([delivered], evening), []);
  assert.equal(expiredOneTimeEvents([delivered], Date.parse(delivered.endAt)).length, 1);
  assert.equal(quickWorkspaceNavigation("帮我打开课表"), "schedule");
  assert.equal(quickWorkspaceNavigation("打开设置"), "settings");
});
test("rejects arbitrary filesystem, shell and undeclared fields instead of coercing model actions", () => {
  for (const input of [
    { type: "shell", command: "anything" },
    { type: "note.create", title: "a", content: "b", path: "C:/x.md" },
    { type: "schedule.remove", id: "../../" },
    {
      type: "schedule.create",
      event: {
        title: "a",
        startAt: "2026-11-16T01:30:00.000Z",
        endAt: "2026-11-16T02:00:00.000Z",
        timetableCourseId: "forged",
      },
    },
  ])
    assert.equal(assistantActionSchema.safeParse(input).success, false);
  assert.equal(
    assistantPlanSchema.safeParse({ reply: "a", actions: [], run: "code" })
      .success,
    false,
  );
  const remove = assistantActionSchema.parse({
    type: "schedule.remove",
    id: "00000000-0000-4000-8000-000000000001",
  });
  assert.equal(mayRunImmediately(remove, "删除这个日程"), false);
  assert.deepEqual(
    parseModelJson('```json\n{"reply":"ok","actions":[]}\n```'),
    { reply: "ok", actions: [] },
  );
});
test("encodes PCM16 WAV and rejects oversized, malformed or non-16k recordings", () => {
  const bytes = encodeWav(new Float32Array([0, 1, -1, 0.5]));
  validateRecording(bytes);
  const view = new DataView(bytes.buffer);
  assert.equal(view.getInt16(46, true), 32767);
  assert.equal(view.getInt16(48, true), -32768);
  assert.throws(() =>
    validateRecording(encodeWav(new Float32Array(16000 * 121))),
  );
  assert.throws(() =>
    validateRecording(encodeWav(new Float32Array(10), 44100)),
  );
  const invalid = bytes.slice();
  invalid[0] = 0;
  assert.throws(() => validateRecording(invalid));
});
test("aliases the previous plugin workspace to unified AI and exposes the knowledge view", () => {
  assert.equal(parseStudioView("forge"), "ai");
  assert.equal(parseStudioView("knowledge"), "knowledge");
});
