import assert from "node:assert/strict";
import { test } from "node:test";
import { focusSyncLease, focusSyncLeaseMs, focusSyncMessageSchema } from "../src/shared/focus-sync.ts";
import { applyFocusCommand, checkpointFocus, focusCommandSchema, focusRemaining, focusSettingsSchema, focusToday, initialFocusState, migrateFocusState, pauseFocus, recoverFocus, tickFocus, type FocusState } from "../src/shared/focus.ts";

const start = (now = 1_000_000) => applyFocusCommand(initialFocusState(), { type: "start", task: { title: "复习高数" } }, now);
test("mobile focus permission follows only a running focus phase and expires no later than the phase", () => {
  const state = start();
  assert.equal(focusSyncLease({ ...state, now: 1_000_000 }), focusSyncLeaseMs);
  assert.equal(focusSyncLease({ ...state, now: 2_495_000 }), 5_000);
  assert.equal(focusSyncLease({ ...state, now: 2_500_000 }), 0);
  assert.equal(focusSyncLease({ ...pauseFocus(state, 1_060_000), now: 1_060_000 }), 0);
  const breakReady = tickFocus(state, 2_500_000, true);
  assert.equal(focusSyncLease({ ...applyFocusCommand(breakReady, { type: "resume" }, 2_500_000), now: 2_500_000 }), 0);
  assert.equal(focusSyncMessageSchema.safeParse({ type: "focus-dnd", remainingMs: 55_001 }).success, false);
});
test("one click starts a 25-minute focus and repeated starts cannot reset the timer", () => {
  const state = start();
  assert.equal(state.session!.durationMs, 25 * 60_000);
  assert.equal(state.session!.status, "running");
  assert.equal(focusRemaining(state.session!, 1_060_000), 24 * 60_000);
  assert.equal(applyFocusCommand(state, { type: "start" }, 1_060_000), state);
});
test("pauses exclude interruptions from elapsed work, including repeated pause/resume commands", () => {
  let state = start();
  state = applyFocusCommand(state, { type: "pause" }, 1_060_000);
  assert.equal(state.session!.elapsedMs, 60_000);
  assert.equal(focusRemaining(state.session!, 9_000_000), 24 * 60_000);
  const paused = state;
  assert.equal(applyFocusCommand(state, { type: "pause" }, 2_000_000), paused);
  state = applyFocusCommand(state, { type: "resume" }, 9_000_000);
  assert.equal(applyFocusCommand(state, { type: "resume" }, 9_030_000), state);
  state = applyFocusCommand(state, { type: "stop" }, 9_060_000);
  assert.equal(state.session, null);
  assert.equal(state.history[0].focusedMs, 120_000);
  assert.equal(state.history[0].completed, false);
  assert.equal(state.history[0].pauseCount, 1);
});
test("four complete rounds give three short breaks followed by a long break, without auto-starting", () => {
  let state = start(), now = 1_000_000;
  for (let round = 1; round <= 4; round++) {
    now += 25 * 60_000;
    state = tickFocus(state, now, true);
    assert.equal(state.history.length, round);
    assert.equal(state.history[0].completed, true);
    assert.equal(state.session!.phase, round === 4 ? "longBreak" : "shortBreak");
    assert.equal(state.session!.status, "ready");
    assert.equal(state.session!.durationMs, (round === 4 ? 15 : 5) * 60_000);
    assert.equal(tickFocus(state, now + 60_000, true), state);
    state = applyFocusCommand(state, { type: "skipBreak" }, now);
    state = applyFocusCommand(state, { type: "resume" }, now);
  }
  assert.equal(state.session!.roundsCompleted, 4);
});
test("late wake-up cannot manufacture several rounds or trigger an automatic phase", () => {
  let state = start();
  state.settings = { ...state.settings, autoStartBreaks: true, autoStartFocus: true };
  const next = tickFocus(state, 1_000_000 + 8 * 3600_000, true);
  assert.equal(next.history.length, 1);
  assert.equal(next.history[0].focusedMs, 25 * 60_000);
  assert.equal(next.session!.phase, "shortBreak");
  assert.equal(next.session!.status, "ready");
  assert.equal(tickFocus(next, 1_000_000 + 10 * 3600_000, true), next);
});
test("sleep, clean shutdown and crash recovery keep their pause boundary and never count offline time", () => {
  const state = start();
  const sleeping = pauseFocus(state, 1_060_000, "sleep");
  assert.equal(sleeping.session!.pauseReason, "sleep");
  assert.equal(sleeping.session!.elapsedMs, 60_000);
  assert.equal(tickFocus(sleeping, 99_000_000, true), sleeping);
  const checkpoint = checkpointFocus(state, 1_045_000);
  const recovered = recoverFocus(checkpoint);
  assert.equal(recovered.session!.status, "paused");
  assert.equal(recovered.session!.elapsedMs, 45_000);
  assert.equal(recovered.session!.remainingMs, 25 * 60_000 - 45_000);
  assert.equal(recoverFocus(recovered), recovered);
  assert.equal(pauseFocus(state, 1_030_000, "closed").session!.elapsedMs, 30_000);
});
test("settings changes preserve the active plan, and task changes are only allowed before a focus", () => {
  let state = start();
  state = { ...state, settings: { ...state.settings, focusMinutes: 50, shortBreakMinutes: 10 } };
  assert.throws(() => applyFocusCommand(state, { type: "setTask", task: { title: "另一个任务" } }, 1_100_000), /进行中/);
  assert.equal(applyFocusCommand(state, { type: "skipBreak" }, 1_100_000), state);
  state = tickFocus(state, 2_500_000, true);
  assert.equal(state.session!.durationMs, 5 * 60_000);
  state = applyFocusCommand(state, { type: "setTask", task: { title: "写笔记" } }, 2_500_000);
  assert.equal(state.session!.title, "写笔记");
  assert.equal(state.history[0].title, "复习高数");
  state = applyFocusCommand(state, { type: "skipBreak" }, 2_500_000);
  assert.equal(state.session!.durationMs, 25 * 60_000);
});
test("automatic rest is opt-in and each completed phase is recorded exactly once", () => {
  const state = start(); state.settings.autoStartBreaks = true;
  const next = tickFocus(state, 2_500_000, true);
  assert.equal(next.session!.status, "running");
  assert.equal(next.session!.phase, "shortBreak");
  assert.equal(tickFocus(next, 2_500_000, true), next);
  assert.equal(next.history.length, 1);
});
test("strict focus commands reject arbitrary operations and retired phone settings", () => {
  assert.equal(focusCommandSchema.safeParse({ type: "shell", command: "anything" }).success, false);
  assert.equal(focusCommandSchema.safeParse({ type: "start", apiKey: "ignored" }).success, false);
  assert.equal(focusSettingsSchema.safeParse({ focusMinutes: 0 }).success, false);
  assert.equal(focusSettingsSchema.safeParse({ phonePlatform: "android" }).success, false);
  assert.equal(focusSettingsSchema.safeParse({ phoneAutoDnd: true }).success, false);
  assert.equal(focusSettingsSchema.safeParse({ remindPhone: true }).success, false);
});

test("retiring phone options preserves saved settings, the active plan, checkpoints and history", () => {
  const current = checkpointFocus(start(), 1_030_000);
  const past = applyFocusCommand(start(500_000), {type:'stop'}, 530_000).history;
  const legacy = {...current, history:past, settings:{...current.settings,focusMinutes:50,shortBreakMinutes:10,remindPhone:true,phonePlatform:'coloros',phoneAutoDnd:true}};
  const before = structuredClone(legacy);
  const migrated = migrateFocusState(legacy);
  assert.deepEqual(migrated.session, before.session);
  assert.deepEqual(migrated.history, before.history);
  assert.equal(migrated.settings.focusMinutes, 50);
  assert.equal(migrated.settings.shortBreakMinutes, 10);
  assert.equal(migrated.session!.plan.focusMinutes, 25);
  assert.equal(migrated.session!.elapsedMs, 30_000);
  for(const key of ['remindPhone','phonePlatform','phoneAutoDnd']) assert.equal(Object.hasOwn(migrated.settings,key),false);
  assert.deepEqual(legacy, before, 'migration must not mutate its input');
  assert.deepEqual(migrateFocusState(migrated), migrated);
});

test("legacy phone migration never loosens validation of other settings or records", () => {
  const current = start();
  assert.throws(()=>migrateFocusState({...current,settings:{...current.settings,phonePlatform:'android',focusMinutes:0}}));
  assert.throws(()=>migrateFocusState({...current,settings:{...current.settings,phoneAutoDnd:true,command:'shell'}}));
  assert.throws(()=>migrateFocusState({...current,session:{...current.session,remainingMs:-1}}));
});
test("daily records include actual partial work but only completed phases count as completed rounds", () => {
  let state: FocusState = start(Date.parse("2026-11-15T01:00:00Z"));
  state = applyFocusCommand(state, { type: "stop" }, Date.parse("2026-11-15T01:02:00Z"));
  const today = focusToday(state.history, Date.parse("2026-11-15T02:00:00Z"));
  assert.equal(today.completed, 0); assert.equal(today.focusedMs, 120_000);
  assert.equal(focusToday(state.history, Date.parse("2026-11-16T02:00:00Z")).focusedMs, 0);
});
