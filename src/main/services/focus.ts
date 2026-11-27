import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app, Notification } from "electron";
import { applyFocusCommand, checkpointFocus, focusCommandSchema, focusSettingsSchema, migrateFocusState, initialFocusState, pauseFocus, recoverFocus, tickFocus, type FocusSnapshot, type FocusState } from "../../shared/focus";
import { writeJsonAtomic } from "./settings-store";
import { listSchedule } from "./schedule";

let state: FocusState | null = null;
let chain = Promise.resolve();
let checkpointAt = 0;
let onChange: (() => void) | undefined;
let onOpen: (() => void) | undefined;
const path = () => join(app.getPath("userData"), "focus.json");
async function load(): Promise<FocusState> {
  if (state) return state;
  let stored: FocusState;
  let migrated = false;
  try {
    const raw = JSON.parse(await readFile(path(), "utf8"));
    stored = migrateFocusState(raw);
    migrated = JSON.stringify(raw) !== JSON.stringify(stored);
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("专注记录无法读取，原文件已保留。");
    stored = initialFocusState();
  }
  const next = recoverFocus(stored);
  if (next !== stored || migrated) await writeJsonAtomic(path(), next);
  state = next;
  checkpointAt = Date.now();
  return next;
}
function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const job = chain.then(operation);
  chain = job.then(() => undefined, () => undefined);
  return job;
}
async function commit(next: FocusState, announce = true): Promise<void> {
  await writeJsonAtomic(path(), next);
  state = next;
  checkpointAt = Date.now();
  if (announce) onChange?.();
}
function notifyPhase(previous: FocusState, next: FocusState): void {
  if (previous.session?.id === next.session?.id || !next.session || !next.settings.notifications || !Notification.isSupported()) return;
  const focusDone = previous.session?.phase === "focus";
  try {
    const notification = new Notification({ title: focusDone ? "这轮专注完成了" : "休息结束", body: focusDone ? (next.session.phase === "longBreak" ? "这组已完成，可以长休息一会儿。" : "起来活动一下，休息一会儿。") : "准备好了，就开始下一轮。", silent: true });
    notification.on("click", () => onOpen?.());
    notification.show();
  } catch { /* Timer state is independent of system notification availability. */ }
}
export async function getFocusSnapshot(): Promise<FocusSnapshot> {
  return serialize(async () => ({ ...await load(), now: Date.now() }));
}
export async function commandFocus(input: unknown): Promise<FocusSnapshot> {
  const command = focusCommandSchema.parse(input);
  return serialize(async () => {
    const before = await load(), now = Date.now();
    if ((command.type === "start" || command.type === "setTask") && command.task?.eventId) {
      if (!(await listSchedule()).some(event => event.id === command.task!.eventId)) throw new Error("关联的日程已不存在，请重新选择。");
    }
    const settled = tickFocus(before, now, true, randomUUID);
    const next = applyFocusCommand(settled, command, now, randomUUID);
    if (next !== before) { await commit(next); notifyPhase(before, settled); }
    return { ...next, now };
  });
}
export async function saveFocusSettings(input: unknown): Promise<FocusSnapshot> {
  const settings = focusSettingsSchema.parse(input);
  return serialize(async () => {
    const previous = await load();
    const next = { ...previous, settings };
    await commit(next);
    return { ...next, now: Date.now() };
  });
}
export async function pauseFocusForSystem(reason: "sleep" | "closed"): Promise<void> {
  await serialize(async () => {
    const previous = await load();
    // Sleeping/closing never credits a phase or starts a new one.
    const next = pauseFocus(previous, Date.now(), reason);
    if (next !== previous) await commit(next);
  });
}
export function initializeFocus(changed: () => void, open: () => void): () => void {
  onChange = changed; onOpen = open;
  const update = () => serialize(async () => {
    const previous = await load(), now = Date.now();
    const next = tickFocus(previous, now, true, randomUUID);
    if (next !== previous) { await commit(next); notifyPhase(previous, next); }
    else if (next.session?.status === "running" && now - checkpointAt >= 15_000) await commit(checkpointFocus(next, now), false);
  }).catch(() => { /* Views expose storage failures without stopping the app. */ });
  void update();
  const timer = setInterval(() => void update(), 500);
  return () => { clearInterval(timer); onChange = undefined; onOpen = undefined; };
}
