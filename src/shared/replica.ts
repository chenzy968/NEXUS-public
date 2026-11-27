import { z } from "zod";
import { scheduleEventSchema } from "./domain.ts";
import { timetableWorkbookSchema } from "./timetable.ts";
import { tailnetEndpointSchema } from "./sync-link.ts";

export const deviceIdSchema = z.string().uuid();
export const replicaKindSchema = z.enum([
  "event",
  "note",
  "memory",
  "timetable",
]);
export type ReplicaKind = z.infer<typeof replicaKindSchema>;
const idSchema = z
  .string()
  .min(1)
  .max(240)
  .regex(/^[a-zA-Z0-9:_-]+$/);
export const portableNoteSchema = z
  .object({
    id: idSchema,
    title: z.string().trim().min(1).max(240),
    content: z.string().max(300000),
    updatedAt: z.string().datetime(),
    provenance: z.string().max(500).optional(),
    readOnlySource: z.boolean().optional(),
  })
  .strict();
export const portableMemorySchema = z
  .object({
    id: idSchema,
    title: z.string().trim().min(1).max(240),
    content: z.string().trim().min(1).max(20000),
    evidence: z.string().max(2000),
    sourceLabel: z.string().max(500),
    sourceImageId: z.string().uuid().optional(),
    confirmedAt: z.string().datetime(),
    mentions: z.number().int().min(1).max(100000).default(1),
  })
  .strict();
export type PortableNote = z.infer<typeof portableNoteSchema>;
export type PortableMemory = z.infer<typeof portableMemorySchema>;
export const clockSchema = z
  .record(deviceIdSchema, z.number().int().min(1).max(1_000_000_000))
  .refine(
    (clock) => Object.keys(clock).length > 0 && Object.keys(clock).length <= 32,
    "设备版本信息无效",
  );
export type VectorClock = z.infer<typeof clockSchema>;
export const replicaRecordSchema = z
  .object({
    kind: replicaKindSchema,
    id: idSchema,
    clock: clockSchema,
    modifiedAt: z.string().datetime(),
    deleted: z.boolean(),
    data: z.unknown(),
  })
  .strict();
export type ReplicaRecord = z.infer<typeof replicaRecordSchema>;
export interface ReplicaConflict {
  key: string;
  local: ReplicaRecord;
  remote: ReplicaRecord;
}
export interface ReplicaState {
  records: ReplicaRecord[];
  conflicts: ReplicaConflict[];
}
export function recordKey(record: Pick<ReplicaRecord, "kind" | "id">) {
  return `${record.kind}:${record.id}`;
}
export function canonical(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return (
    "{" +
    Object.keys(value as object)
      .sort()
      .map(
        (key) =>
          JSON.stringify(key) +
          ":" +
          canonical((value as Record<string, unknown>)[key]),
      )
      .join(",") +
    "}"
  );
}
export function validateReplica(raw: unknown): ReplicaRecord {
  const record = replicaRecordSchema.parse(raw);
  if (record.deleted) {
    if (record.data !== null) throw Error("删除记录不能携带正文。");
    return record;
  }
  const data =
    record.kind === "event"
      ? scheduleEventSchema.parse(record.data)
      : record.kind === "note"
        ? portableNoteSchema.parse(record.data)
        : record.kind === "memory"
          ? portableMemorySchema.parse(record.data)
          : timetableWorkbookSchema.parse(record.data);
  if (record.kind !== "timetable" && "id" in data && data.id !== record.id)
    throw Error("同步记录身份不一致。");
  if (record.kind === "event") {
    const event = scheduleEventSchema.parse(data);
    if (
      Date.parse(event.endAt) <= Date.parse(event.startAt) ||
      (event.timetableCourseId && event.autoDelete) ||
      (event.parentEventId &&
        (event.parentEventId === event.id || event.layer !== "overlay"))
    )
      throw Error("同步日程的时间或层级无效。");
  }
  return { ...record, data };
}
export function compareClocks(
  a: VectorClock,
  b: VectorClock,
): "equal" | "newer" | "older" | "concurrent" {
  let greater = false,
    less = false;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    greater ||= (a[key] ?? 0) > (b[key] ?? 0);
    less ||= (a[key] ?? 0) < (b[key] ?? 0);
  }
  return greater && less
    ? "concurrent"
    : greater
      ? "newer"
      : less
        ? "older"
        : "equal";
}
export function joinClocks(a: VectorClock, b: VectorClock): VectorClock {
  const result = { ...a };
  for (const [key, value] of Object.entries(b))
    result[key] = Math.max(result[key] ?? 0, value);
  return result;
}
export function localReplica(
  previous: ReplicaRecord | undefined,
  kind: ReplicaKind,
  id: string,
  data: unknown,
  deviceId: string,
  deleted = false,
  now = new Date().toISOString(),
): ReplicaRecord {
  deviceIdSchema.parse(deviceId);
  const clock = { ...(previous?.clock ?? {}) };
  clock[deviceId] = (clock[deviceId] ?? 0) + 1;
  return validateReplica({
    kind,
    id,
    clock,
    modifiedAt: now,
    deleted,
    data: deleted ? null : data,
  });
}
export function mergeReplicas(
  state: ReplicaState,
  incoming: unknown[],
): { state: ReplicaState; changed: ReplicaRecord[] } {
  if (incoming.length > 10000) throw Error("同步记录过多。");
  const parsed = incoming.map(validateReplica),
    byKey = new Map(state.records.map((record) => [recordKey(record), record])),
    conflicts = [...state.conflicts],
    changed: ReplicaRecord[] = [];
  for (const remote of parsed) {
    const key = recordKey(remote),
      local = byKey.get(key);
    if (!local) {
      byKey.set(key, remote);
      changed.push(remote);
      continue;
    }
    const order = compareClocks(remote.clock, local.clock);
    if (order === "newer") {
      byKey.set(key, remote);
      changed.push(remote);
      for (let i = conflicts.length - 1; i >= 0; i--)
        if (
          conflicts[i].key === key &&
          ["equal", "newer"].includes(
            compareClocks(remote.clock, conflicts[i].remote.clock),
          )
        )
          conflicts.splice(i, 1);
    } else if (order === "equal") {
      if (
        remote.deleted !== local.deleted ||
        canonical(remote.data) !== canonical(local.data)
      )
        throw Error("同一版本的同步内容不一致。");
    } else if (order === "concurrent") {
      if (
        remote.deleted === local.deleted &&
        canonical(remote.data) === canonical(local.data)
      ) {
        const merged = {
          ...local,
          clock: joinClocks(local.clock, remote.clock),
        };
        byKey.set(key, merged);
        changed.push(merged);
      } else if (
        !conflicts.some(
          (conflict) =>
            conflict.key === key &&
            canonical(conflict.remote.clock) === canonical(remote.clock),
        )
      ) {
        if (conflicts.length >= 100)
          throw Error("待处理的同步冲突过多，请先处理。");
        conflicts.push({ key, local, remote });
      }
    }
  }
  if (byKey.size > 10000) throw Error("本地同步记录已达上限。");
  return {
    state: {
      records: [...byKey.values()],
      conflicts: conflicts.map((conflict) => ({
        ...conflict,
        local: byKey.get(conflict.key) ?? conflict.local,
      })),
    },
    changed,
  };
}
export function resolveReplicaConflict(
  state: ReplicaState,
  key: string,
  choice: "local" | "remote",
  deviceId: string,
): { state: ReplicaState; record: ReplicaRecord } {
  const matches = state.conflicts.filter((conflict) => conflict.key === key);
  if (!matches.length) throw Error("冲突已处理。");
  const current =
      state.records.find((record) => recordKey(record) === key) ??
      matches[0].local,
    selected = choice === "local" ? current : matches.at(-1)!.remote;
  const all = matches.reduce(
      (clock, conflict) => joinClocks(clock, conflict.remote.clock),
      current.clock,
    ),
    record = localReplica(
      { ...selected, clock: all },
      selected.kind,
      selected.id,
      selected.data,
      deviceId,
      selected.deleted,
    );
  return {
    state: {
      records: state.records.map((old) =>
        recordKey(old) === key ? record : old,
      ),
      conflicts: state.conflicts.filter((conflict) => conflict.key !== key),
    },
    record,
  };
}
export function expireReplicaEvents(
  state: ReplicaState,
  deviceId: string,
  now = Date.now(),
): { state: ReplicaState; changed: ReplicaRecord[] } {
  const changed: ReplicaRecord[] = [];
  const records = state.records.map((record) => {
    if (record.kind !== "event" || record.deleted) return record;
    const event = scheduleEventSchema.parse(record.data);
    if (
      !event.autoDelete ||
      event.timetableCourseId ||
      Date.parse(event.endAt) > now
    )
      return record;
    const tombstone = localReplica(
      record,
      "event",
      record.id,
      null,
      deviceId,
      true,
      new Date(now).toISOString(),
    );
    changed.push(tombstone);
    return tombstone;
  });
  return { state: { ...state, records }, changed };
}
export function changesForManifest(
  records: ReplicaRecord[],
  manifest: { key: string; clock: VectorClock }[],
): ReplicaRecord[] {
  if (manifest.length > 10000) throw Error("同步索引过大。");
  const clocks = new Map(
    manifest.map((entry) => [entry.key, clockSchema.parse(entry.clock)]),
  );
  return records.filter((record) => {
    const clock = clocks.get(recordKey(record));
    if (!clock) return true;
    return ["newer", "concurrent"].includes(compareClocks(record.clock, clock));
  });
}

export const peerDeviceSchema = z
  .object({
    id: deviceIdSchema,
    name: z.string().trim().min(1).max(80),
    secret: z.string().regex(/^[a-zA-Z0-9_-]{43}$/),
    pairedAt: z.string().datetime(),
    endpoint: tailnetEndpointSchema.optional(),
  })
  .strict();
export type PeerDevice = z.infer<typeof peerDeviceSchema>;
export const peerSettingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    deviceId: deviceIdSchema,
    deviceName: z.string().trim().min(1).max(80),
    peers: z.array(peerDeviceSchema).max(20).default([]),
    transport: z.enum(["webrtc", "tailscale"]).default("webrtc"),
    tailnet: z
      .object({
        host: z
          .string()
          .refine(
            (v) => !v || tailnetEndpointSchema.shape.host.safeParse(v).success,
            "Tailscale 地址无效",
          )
          .default(""),
        port: tailnetEndpointSchema.shape.port,
      })
      .strict()
      .default({}),
    signaling: z
      .object({
        host: z
          .string()
          .max(200)
          .regex(/^[a-zA-Z0-9.-]+$/)
          .default("0.peerjs.com"),
        port: z.number().int().min(1).max(65535).default(443),
        path: z
          .string()
          .max(100)
          .regex(/^\/[a-zA-Z0-9/_-]*$/)
          .default("/"),
      })
      .strict()
      .default({}),
    turn: z
      .object({
        urls: z
          .array(
            z
              .string()
              .max(500)
              .regex(
                /^turns?:[a-zA-Z0-9.[\]:_-]+(?:\?transport=(?:udp|tcp))?$/,
              ),
          )
          .max(8)
          .default([]),
        username: z.string().max(500).default(""),
        credential: z.string().max(2000).default(""),
      })
      .strict()
      .default({}),
  })
  .strict();
export type PeerSettings = z.infer<typeof peerSettingsSchema>;
export interface PeerInvite {
  deviceId: string;
  deviceName: string;
  secret: string;
  expiresAt: number;
  endpoint?: z.infer<typeof tailnetEndpointSchema>;
}
export function encodeInvite(invite: PeerInvite): string {
  const data = new TextEncoder().encode(JSON.stringify(invite));
  return "NEXUS1." + toBase64(data);
}
export function decodeInvite(text: string, now = Date.now()): PeerInvite {
  if (text.length > 2000 || !text.trim().startsWith("NEXUS1."))
    throw Error("配对口令格式不正确。");
  let data: unknown;
  try {
    data = JSON.parse(
      new TextDecoder().decode(fromBase64(text.trim().slice(7))),
    );
  } catch {
    throw Error("配对口令无法读取。");
  }
  const invite = z
    .object({
      deviceId: deviceIdSchema,
      deviceName: z.string().min(1).max(80),
      secret: peerDeviceSchema.shape.secret,
      expiresAt: z.number().finite(),
      endpoint: tailnetEndpointSchema.optional(),
    })
    .strict()
    .parse(data);
  if (invite.expiresAt < now || invite.expiresAt > now + 15 * 60000)
    throw Error("配对口令已过期，请重新生成。");
  return invite;
}
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
export function fromBase64(value: string): Uint8Array {
  if (!/^[a-zA-Z0-9_-]*$/.test(value)) throw Error("编码无效。");
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
export function randomSecret(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(32)));
}
function buffer(bytes: Uint8Array): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}
export async function encryptPeer(
  secret: string,
  value: unknown,
  aad: string,
): Promise<{ iv: string; data: string }> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  if (bytes.length > 256000) throw Error("单个同步消息过大。");
  const key = await crypto.subtle.importKey(
      "raw",
      buffer(fromBase64(secret)),
      { name: "AES-GCM" },
      false,
      ["encrypt"],
    ),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: buffer(iv),
      additionalData: buffer(new TextEncoder().encode(aad)),
    },
    key,
    buffer(bytes),
  );
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(data)) };
}
export async function decryptPeer(
  secret: string,
  packet: unknown,
  aad: string,
): Promise<unknown> {
  const value = z
    .object({ iv: z.string().max(30), data: z.string().max(350000) })
    .strict()
    .parse(packet);
  const iv = fromBase64(value.iv);
  if (iv.length !== 12) throw Error("加密消息无效。");
  const key = await crypto.subtle.importKey(
    "raw",
    buffer(fromBase64(secret)),
    { name: "AES-GCM" },
    false,
    ["decrypt"],
  );
  const data = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: buffer(iv),
      additionalData: buffer(new TextEncoder().encode(aad)),
    },
    key,
    buffer(fromBase64(value.data)),
  );
  return JSON.parse(new TextDecoder().decode(data));
}
