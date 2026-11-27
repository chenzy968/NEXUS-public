import assert from "node:assert/strict";
import test from "node:test";
import { feishuScheduleFromText } from "../src/shared/feishu-schedule.ts";

const sent = Date.parse("2026-11-23T18:00:00+08:00");

test("Feishu work notices use the sender's date for relative dates and preserve explicit ranges", () => {
  const notice = feishuScheduleFromText("通知：明天下午两点到三点评审新版方案", sent, sent + 60_000);
  assert.equal(notice?.title, "评审新版方案");
  assert.equal(notice?.startAt, "2026-11-24T06:00:00.000Z");
  assert.equal(notice?.endAt, "2026-11-24T07:00:00.000Z");
  assert.equal(feishuScheduleFromText("明天下午两点评审新版方案", sent, sent + 86_400_000), null);
});

test("Feishu work notices handle calendar dates, full-width clocks and consecutive weekdays", () => {
  const date = feishuScheduleFromText("项目评审 2026-11-24 １４：００—１５：３０", sent, sent);
  assert.equal(date?.title, "项目评审");
  assert.equal(date?.endAt, "2026-11-24T07:30:00.000Z");
  const day = feishuScheduleFromText("下周一上午九点到会议室开会", sent, sent);
  assert.equal(day?.startAt, "2026-11-30T01:00:00.000Z");
  assert.equal(day?.endAt, "2026-11-30T01:30:00.000Z");
  assert.match(day?.notes ?? "", /30 分钟/);
});

test("Feishu work notices skip uncertain, rescheduled, personal, repeated and conflicting times", () => {
  for (const text of [
    "明天下午开会", "明天10点可以开会吗？", "会议暂定明天9点", "会议改到明天9点", "日程取消，明天9点不再开会",
    "每周五10点周会", "我明天9点自己参加评审", "明天10点项目评审，下午15点上线", "2026年2月30日10点开会", "明天9点取快递",
  ]) assert.equal(feishuScheduleFromText(text, sent, sent), null, text);
});
