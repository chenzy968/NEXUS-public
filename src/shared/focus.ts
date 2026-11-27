import { z } from "zod";

export const focusSettingsSchema = z.object({
  focusMinutes: z.number().int().min(1).max(180).default(25),
  shortBreakMinutes: z.number().int().min(1).max(30).default(5),
  longBreakMinutes: z.number().int().min(1).max(90).default(15),
  rounds: z.number().int().min(2).max(8).default(4),
  autoStartBreaks: z.boolean().default(false),
  autoStartFocus: z.boolean().default(false),
  notifications: z.boolean().default(true),
}).strict();
export type FocusSettings = z.infer<typeof focusSettingsSchema>;
export const focusPhaseSchema = z.enum(["focus", "shortBreak", "longBreak"]);
export type FocusPhase = z.infer<typeof focusPhaseSchema>;
export const FOCUS_PHASE_NAMES: Record<FocusPhase, string> = { focus: "专注", shortBreak: "短休息", longBreak: "长休息" };
export const focusPlanSchema = focusSettingsSchema.pick({ focusMinutes: true, shortBreakMinutes: true, longBreakMinutes: true, rounds: true });
export const focusSessionSchema = z.object({
  id: z.string().uuid(), cycleId: z.string().uuid(), title: z.string().max(120), eventId: z.string().uuid().optional(),
  phase: focusPhaseSchema, status: z.enum(["running", "paused", "ready"]),
  plan: focusPlanSchema, roundsCompleted: z.number().int().min(0),
  durationMs: z.number().int().positive(), remainingMs: z.number().min(0), elapsedMs: z.number().min(0),
  runStartedAt: z.number().nullable(), phaseStartedAt: z.number(), pauseCount: z.number().int().min(0),
  pauseReason: z.enum(["user", "sleep", "closed", "recovered"]).optional(),
}).strict();
export type FocusSession = z.infer<typeof focusSessionSchema>;
export const focusRecordSchema = z.object({
  id: z.string().uuid(), title: z.string().max(120), eventId: z.string().uuid().optional(),
  startedAt: z.number(), endedAt: z.number(), focusedMs: z.number().nonnegative(), completed: z.boolean(), pauseCount: z.number().int().min(0),
}).strict();
export type FocusRecord = z.infer<typeof focusRecordSchema>;
export const focusStateSchema = z.object({
  version: z.literal(1), settings: focusSettingsSchema, session: focusSessionSchema.nullable(), history: z.array(focusRecordSchema).max(1000),
}).strict();
export type FocusState = z.infer<typeof focusStateSchema>;
/** Retire only the removed phone options; retain strict validation of timer and history. */
export function migrateFocusState(input: unknown): FocusState {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const value = input as Record<string, unknown>;
    if (value.settings && typeof value.settings === "object" && !Array.isArray(value.settings)) {
      const { remindPhone: _remind, phonePlatform: _platform, phoneAutoDnd: _dnd, ...settings } = value.settings as Record<string, unknown>;
      return focusStateSchema.parse({ ...value, settings });
    }
  }
  return focusStateSchema.parse(input);
}
export interface FocusSnapshot extends FocusState { now: number }
export const focusTaskSchema = z.object({ title: z.string().trim().max(120).default(""), eventId: z.string().uuid().optional() }).strict();
export const focusCommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), task: focusTaskSchema.optional() }).strict(),
  z.object({ type: z.literal("pause") }).strict(),
  z.object({ type: z.literal("resume") }).strict(),
  z.object({ type: z.literal("stop") }).strict(),
  z.object({ type: z.literal("skipBreak") }).strict(),
  z.object({ type: z.literal("setTask"), task: focusTaskSchema }).strict(),
]);
export type FocusCommand = z.infer<typeof focusCommandSchema>;
export function initialFocusState(): FocusState { return { version: 1, settings: focusSettingsSchema.parse({}), session: null, history: [] }; }

export function focusRemaining(session: FocusSession, now: number): number {
  if (session.status !== "running" || session.runStartedAt === null) return session.remainingMs;
  return Math.max(0, session.remainingMs - Math.max(0, now - session.runStartedAt));
}
export function focusTimeLabel(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
export function checkpointFocus(state: FocusState, now: number): FocusState {
  const current = state.session;
  if (!current || current.status !== "running") return state;
  const remainingMs = focusRemaining(current, now);
  return { ...state, session: { ...current, remainingMs, elapsedMs: current.elapsedMs + current.remainingMs - remainingMs, runStartedAt: now } };
}
export function pauseFocus(state: FocusState, now: number, reason: FocusSession["pauseReason"] = "user"): FocusState {
  if (state.session?.status !== "running") return state;
  const next = checkpointFocus(state, now), session = next.session!;
  return { ...next, session: { ...session, status: "paused", runStartedAt: null, pauseReason: reason, pauseCount: session.pauseCount + (reason === "user" ? 1 : 0) } };
}
/** Offline time is never inferred as focused work. Resume the last persisted checkpoint. */
export function recoverFocus(state: FocusState): FocusState {
  if (state.session?.status !== "running") return state;
  return { ...state, session: { ...state.session, status: "paused", runStartedAt: null, pauseReason: "recovered" } };
}
function recordFocus(state: FocusState, session: FocusSession, now: number, completed: boolean): FocusState {
  if (session.phase !== "focus" || session.elapsedMs <= 0 || state.history.some(record => record.id === session.id)) return state;
  const record: FocusRecord = { id: session.id, title: session.title, eventId: session.eventId, startedAt: session.phaseStartedAt, endedAt: now, focusedMs: Math.min(session.durationMs, session.elapsedMs), completed, pauseCount: session.pauseCount };
  return { ...state, history: [record, ...state.history].slice(0, 1000) };
}
function nextPhase(session: FocusSession, phase: FocusPhase, now: number, id: () => string): FocusSession {
  const durationMs = (phase === "focus" ? session.plan.focusMinutes : phase === "shortBreak" ? session.plan.shortBreakMinutes : session.plan.longBreakMinutes) * 60_000;
  return { ...session, id: id(), phase, status: "ready", durationMs, remainingMs: durationMs, elapsedMs: 0, runStartedAt: null, phaseStartedAt: now, pauseCount: 0, pauseReason: undefined };
}
/** Advance at most one phase. A late wake-up cannot manufacture several completed rounds. */
export function tickFocus(state: FocusState, now: number, allowAutoStart: boolean, id = () => crypto.randomUUID()): FocusState {
  const current = state.session;
  if (!current || current.status !== "running" || focusRemaining(current, now) > 0) return state;
  const settled = checkpointFocus(state, now), session = settled.session!;
  let next = recordFocus(settled, session, now, true);
  const count = session.roundsCompleted + (session.phase === "focus" ? 1 : 0);
  const phase: FocusPhase = session.phase === "focus" ? (count % session.plan.rounds === 0 ? "longBreak" : "shortBreak") : "focus";
  const upcoming = nextPhase({ ...session, roundsCompleted: count }, phase, now, id);
  const lateBy = now - ((current.runStartedAt ?? now) + current.remainingMs);
  const automatic = allowAutoStart && lateBy <= 2000 && (phase === "focus" ? state.settings.autoStartFocus : state.settings.autoStartBreaks);
  next = { ...next, session: automatic ? { ...upcoming, status: "running", runStartedAt: now } : upcoming };
  return next;
}
export function applyFocusCommand(state: FocusState, command: FocusCommand, now: number, id = () => crypto.randomUUID()): FocusState {
  const session = state.session;
  if (command.type === "start") {
    if (session) return state;
    const durationMs = state.settings.focusMinutes * 60_000;
    const { focusMinutes, shortBreakMinutes, longBreakMinutes, rounds } = state.settings;
    return { ...state, session: { id: id(), cycleId: id(), title: command.task?.title ?? "", eventId: command.task?.eventId, phase: "focus", status: "running", plan: { focusMinutes, shortBreakMinutes, longBreakMinutes, rounds }, roundsCompleted: 0, durationMs, remainingMs: durationMs, elapsedMs: 0, runStartedAt: now, phaseStartedAt: now, pauseCount: 0 } };
  }
  if (!session) return state;
  if (command.type === "pause") return pauseFocus(state, now);
  if (command.type === "resume") return session.status === "running" ? state : { ...state, session: { ...session, status: "running", runStartedAt: now, pauseReason: undefined, ...(session.status === "ready" ? { phaseStartedAt: now } : {}) } };
  if (command.type === "stop") {
    const next = checkpointFocus(state, now);
    return { ...recordFocus(next, next.session!, now, false), session: null };
  }
  if (command.type === "skipBreak") return session.phase === "focus" ? state : { ...state, session: nextPhase(session, "focus", now, id) };
  if (command.type === "setTask") {
    if (session.phase === "focus" && session.status !== "ready") throw new Error("这轮专注进行中，请先结束本次或在休息时更换任务。");
    return { ...state, session: { ...session, title: command.task.title, eventId: command.task.eventId } };
  }
  return state;
}
const focusDayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" });
export function focusToday(history: FocusRecord[], now: number) {
  const target = focusDayFormat.format(now);
  const records = history.filter(record => focusDayFormat.format(record.endedAt) === target);
  return { completed: records.filter(record => record.completed).length, focusedMs: records.reduce((sum, record) => sum + record.focusedMs, 0), records };
}
