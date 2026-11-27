import { z } from "zod";

const boundedText = (max: number) =>
  z
    .string()
    .max(max)
    .catch("")
    .default("");

const finiteNumber = z.number().finite().catch(0).default(0);
const booleanValue = z.boolean().catch(false).default(false);

export const logicMessageSchema = z
  .object({
    id: z.number().int().nonnegative(),
    who: z.enum(["logic", "you", "system"]).catch("system"),
    text: boundedText(20_000),
    kind: boundedText(120),
    ts: finiteNumber,
    time: boundedText(32),
    exec: boundedText(500).optional(),
    exec_kind: boundedText(40).optional()
  })
  .passthrough();

export type LogicMessage = z.infer<typeof logicMessageSchema>;

export const logicStateSchema = z
  .object({
    attitude: finiteNumber,
    attitude_name: boundedText(80),
    attitude_reason: boundedText(500),
    address: boundedText(120),
    affinity: finiteNumber,
    budget_used: finiteNumber,
    budget_total: finiteNumber,
    punish_seconds_today: finiteNumber,
    picklock_used: finiteNumber,
    picklock_quota: finiteNumber,
    silent: booleanValue,
    silent_left: finiteNumber,
    proactive: booleanValue,
    backend: boundedText(80),
    hotkey: boundedText(120),
    away: booleanValue,
    away_left: finiteNumber,
    away_reason: boundedText(500),
    away_minutes: finiteNumber,
    memory: z.record(z.string(), z.unknown()).catch({}).default({}),
    mood: finiteNumber,
    mood_word: boundedText(80),
    mood_base: finiteNumber,
    mood_earned: finiteNumber,
    arousal: finiteNumber,
    arousal_level: finiteNumber,
    arousal_name: boundedText(80),
    debt: boundedText(500),
    debt_level: finiteNumber,
    debt_ms: finiteNumber,
    debt_count: finiteNumber,
    his_arousal: finiteNumber,
    his_level: finiteNumber,
    his_name: boundedText(80),
    physical: booleanValue
  })
  .passthrough();

export type LogicState = z.infer<typeof logicStateSchema>;

export const logicTruthLogSchema = z
  .object({
    time: boundedText(32),
    action: boundedText(120),
    detail: boundedText(1_000)
  })
  .strict();

export const logicTruthSchema = z
  .object({
    attitude_name: boundedText(80),
    attitude_reason: boundedText(500),
    address: boundedText(120),
    affinity: finiteNumber,
    arousal: finiteNumber,
    arousal_name: boundedText(80),
    mood: finiteNumber,
    mood_word: boundedText(80),
    mood_base: finiteNumber,
    mood_earned: finiteNumber,
    his_arousal: finiteNumber,
    his_name: boundedText(80),
    debt: boundedText(500),
    physical: booleanValue,
    fuse: z.array(finiteNumber).length(3).catch([0, 0, 0]),
    soft: z.array(finiteNumber).length(2).catch([0, 0]),
    min_gap: finiteNumber,
    daily_budget: finiteNumber,
    budget_used: finiteNumber,
    picklock_used: finiteNumber,
    picklock_quota: finiteNumber,
    log: z.array(logicTruthLogSchema).max(100).catch([]).default([])
  })
  .passthrough();

export type LogicTruth = z.infer<typeof logicTruthSchema>;

export interface LogicServiceStatus {
  connected: boolean;
  managed: boolean;
  rootPath: string;
  port: number | null;
  lastError: string | null;
}

export interface LogicSnapshot {
  service: LogicServiceStatus;
  state: LogicState | null;
  messages: LogicMessage[];
  lastId: number;
}

export interface LogicActionResult {
  ok: boolean;
  reply?: string;
  error?: string;
}
