import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { z } from "zod";
import {
  canonical,
  decodeInvite,
  encodeInvite,
  localReplica,
  mergeReplicas,
  peerDeviceSchema,
  peerSettingsSchema,
  portableNoteSchema,
  randomSecret,
  recordKey,
  resolveReplicaConflict,
  validateReplica,
  type PeerDevice,
  type PeerInvite,
  type PeerSettings,
  type PortableNote,
  type ReplicaKind,
  type ReplicaRecord,
  type ReplicaState,
} from "../../shared/replica";
import type {
  DesktopSyncSnapshot,
  PublicPeerSettings,
} from "../../shared/peer-desktop";
import type { PeerSyncStatus } from "../../shared/peer-sync";
import type { NoteDocument, NoteInput } from "../../shared/domain";
import { decryptKey, encryptKey, writeJsonAtomic } from "./settings-store";
import { localTailnetHost } from "./tailnet-transport";
import { archiveDeletion, discardRecycleEntry } from "./recycle-bin";
interface Store extends ReplicaState {
  version: 1;
  fingerprints: Record<string, string>;
  pending: ReplicaRecord[];
}
export interface PeerSource {
  kind: ReplicaKind;
  id: string;
  data: unknown;
}
let chain = Promise.resolve(),
  settingsPromise: Promise<PeerSettings> | undefined,
  settingsChain = Promise.resolve();
let adapters: {
  capture: () => Promise<PeerSource[]>;
  apply: (records: ReplicaRecord[]) => Promise<void>;
} = { capture: async () => [], apply: async () => undefined };
let status: PeerSyncStatus = { state: "off", message: "同步未开启", peers: [] },
  lastError: string | undefined;
const invitations = new Map<string, PeerInvite>(),
  fingerprint = (value: unknown) =>
    createHash("sha256").update(canonical(value)).digest("hex");
const storePath = () => join(app.getPath("userData"), "peer-data.json"),
  settingsPath = () => join(app.getPath("userData"), "peer-sync-settings.json");
function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const job = chain.then(operation);
  chain = job.then(
    () => undefined,
    () => undefined,
  );
  return job;
}
async function readStore(): Promise<Store> {
  try {
    const raw = JSON.parse(await readFile(storePath(), "utf8")),
      value = z
        .object({
          version: z.literal(1),
          records: z.array(z.unknown()).max(10000),
          conflicts: z
            .array(
              z.object({
                key: z.string(),
                local: z.unknown(),
                remote: z.unknown(),
              }),
            )
            .max(100),
          fingerprints: z.record(z.string()),
          pending: z.array(z.unknown()).max(10000),
        })
        .strict()
        .parse(raw);
    return {
      ...value,
      records: value.records.map(validateReplica),
      pending: value.pending.map(validateReplica),
      conflicts: value.conflicts.map((conflict) => ({
        ...conflict,
        local: validateReplica(conflict.local),
        remote: validateReplica(conflict.remote),
      })),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return {
        version: 1,
        records: [],
        conflicts: [],
        fingerprints: {},
        pending: [],
      };
    throw Error("同步数据无法读取，原文件已保留。");
  }
}
export function configurePeerData(value: typeof adapters) {
  adapters = value;
}
export function getPeerSettings(): Promise<PeerSettings> {
  if (!settingsPromise)
    settingsPromise = (async () => {
      try {
        const raw = z
            .object({ deviceId: z.string().uuid(), encrypted: z.string() })
            .strict()
            .parse(JSON.parse(await readFile(settingsPath(), "utf8"))),
          decrypted = decryptKey(raw.encrypted);
        if (!decrypted)
          throw Error("同步凭据无法解密，请检查 Windows 安全存储。");
        const settings = peerSettingsSchema.parse(JSON.parse(decrypted));
        if (settings.deviceId !== raw.deviceId) throw Error("设备身份不符。");
        return settings;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        const settings = peerSettingsSchema.parse({
          deviceId: randomUUID(),
          deviceName: "NEXUS 电脑",
        });
        await writeJsonAtomic(settingsPath(), {
          deviceId: settings.deviceId,
          encrypted: encryptKey(JSON.stringify(settings)),
        });
        return settings;
      }
    })();
  return settingsPromise.then((value) => structuredClone(value));
}
async function mutateSettings(
  operation: (current: PeerSettings) => PeerSettings,
) {
  const job = settingsChain.then(async () => {
    const settings = peerSettingsSchema.parse(
      operation(await getPeerSettings()),
    );
    await writeJsonAtomic(settingsPath(), {
      deviceId: settings.deviceId,
      encrypted: encryptKey(JSON.stringify(settings)),
    });
    settingsPromise = Promise.resolve(settings);
    return settings;
  });
  settingsChain = job.then(
    () => undefined,
    () => undefined,
  );
  return job;
}
export async function savePeerSettings(input: unknown) {
  const patch = z
    .object({
      enabled: z.boolean(),
      deviceName: peerSettingsSchema.shape.deviceName,
      transport: peerSettingsSchema.shape.transport.optional(),
      tailnet: peerSettingsSchema.shape.tailnet.optional(),
      signaling: peerSettingsSchema.shape.signaling,
      turn: z
        .object({
          urls: z.array(z.string()),
          username: z.string(),
          credential: z.string().optional(),
          clearCredential: z.boolean().optional(),
        })
        .strict(),
    })
    .strict()
    .parse(input);
  return mutateSettings((current) => {
    const transport = patch.transport ?? current.transport;
    const tailnet =
      transport === "tailscale"
        ? { ...(patch.tailnet ?? current.tailnet), host: localTailnetHost() }
        : (patch.tailnet ?? current.tailnet);
    if (patch.enabled && transport === "tailscale" && !tailnet.host)
      throw Error("请先连接电脑的 Tailscale。");
    return {
      ...current,
      ...patch,
      transport,
      tailnet,
      turn: {
        urls: patch.turn.urls,
        username: patch.turn.username,
        credential: patch.turn.clearCredential
          ? ""
          : patch.turn.credential || current.turn.credential,
      },
    };
  });
}
export async function trustPeer(input: unknown) {
  const peer = peerDeviceSchema.parse(input);
  await mutateSettings((current) => ({
    ...current,
    peers: [...current.peers.filter((value) => value.id !== peer.id), peer],
  }));
  invitations.delete(peer.secret);
}
export async function unpairPeer(input: unknown) {
  const id = z.string().uuid().parse(input);
  await mutateSettings((current) => ({
    ...current,
    peers: current.peers.filter((peer) => peer.id !== id),
  }));
}
export async function createPeerInvite() {
  const settings = await getPeerSettings();
  if (!settings.enabled) throw Error("请先开启同步。");
  if (status.state !== "ready")
    throw Error("同步服务尚未就绪，请稍后再生成口令。");
  const invite: PeerInvite = {
    deviceId: settings.deviceId,
    deviceName: settings.deviceName,
    secret: randomSecret(),
    expiresAt: Date.now() + 600000,
    ...(settings.transport === "tailscale"
      ? {
          endpoint: {
            host: settings.tailnet.host,
            port: settings.tailnet.port,
          },
        }
      : {}),
  };
  invitations.clear();
  invitations.set(invite.secret, invite);
  return encodeInvite(invite);
}
export async function peerInvites() {
  return [...invitations.values()].filter(
    (invite) => invite.expiresAt > Date.now(),
  );
}
export function parsePeerInvite(input: unknown) {
  return decodeInvite(z.string().max(2000).parse(input));
}
export function reportPeerStatus(input: unknown) {
  status = z
    .object({
      state: z.enum(["off", "connecting", "ready", "error"]),
      message: z.string().max(500),
      peers: z
        .array(
          z
            .object({
              id: z.string().uuid(),
              name: z.string().max(80),
              connected: z.boolean(),
              transport: z.string().max(40).optional(),
              lastSync: z.string().datetime().optional(),
            })
            .strict(),
        )
        .max(20),
    })
    .strict()
    .parse(input);
}
function publicSettings(value: PeerSettings): PublicPeerSettings {
  const { peers, turn, ...rest } = value;
  return {
    ...rest,
    peers: peers.map(({ secret: _, ...peer }) => peer),
    turn: {
      urls: turn.urls,
      username: turn.username,
      credentialConfigured: !!turn.credential,
    },
  };
}
export async function peerSnapshot(): Promise<DesktopSyncSnapshot> {
  const [settings, store] = await Promise.all([getPeerSettings(), readStore()]);
  return {
    settings: publicSettings(settings),
    status,
    counts: {
      event: store.records.filter(
        (record) => record.kind === "event" && !record.deleted,
      ).length,
      note: store.records.filter(
        (record) => record.kind === "note" && !record.deleted,
      ).length,
      memory: store.records.filter(
        (record) => record.kind === "memory" && !record.deleted,
      ).length,
      timetable: store.records.filter(
        (record) => record.kind === "timetable" && !record.deleted,
      ).length,
    },
    conflicts: store.conflicts,
    error: lastError,
  };
}
async function capture(store: Store) {
  const settings = await getPeerSettings();
  if (!settings.enabled) return;
  const sources = await adapters.capture(),
    current = new Map(sources.map((source) => [recordKey(source), source]));
  let changed = false;
  for (const [key, source] of current) {
    const signature = fingerprint(source.data);
    if (store.fingerprints[key] === signature) continue;
    const previous = store.records.find((record) => recordKey(record) === key),
      next = localReplica(
        previous,
        source.kind,
        source.id,
        source.data,
        settings.deviceId,
      );
    store.records = store.records
      .filter((record) => recordKey(record) !== key)
      .concat(next);
    store.fingerprints[key] = signature;
    changed = true;
  }
  for (const key of Object.keys(store.fingerprints)) {
    if (current.has(key)) continue;
    const previous = store.records.find((record) => recordKey(record) === key);
    if (previous && !previous.deleted) {
      store.records = store.records
        .filter((record) => recordKey(record) !== key)
        .concat(
          localReplica(
            previous,
            previous.kind,
            previous.id,
            null,
            settings.deviceId,
            true,
          ),
        );
      changed = true;
    }
    delete store.fingerprints[key];
  }
  if (store.records.length > 10000)
    throw Error("同步记录超过 10000 条，请缩小笔记范围。");
  if (changed) await writeJsonAtomic(storePath(), store);
}
async function project(store: Store) {
  if (!store.pending.length) return;
  try {
    await adapters.apply(store.pending);
    const projected = new Set(store.pending.map(recordKey)),
      sources = await adapters.capture();
    for (const source of sources) {
      const key = recordKey(source);
      if (projected.has(key))
        store.fingerprints[key] = fingerprint(source.data);
    }
    for (const record of store.pending)
      if (record.deleted) delete store.fingerprints[recordKey(record)];
    store.pending = [];
    await writeJsonAtomic(storePath(), store);
    lastError = undefined;
  } catch (error) {
    lastError =
      error instanceof Error ? error.message : "同步内容已保留，等待写入。";
    throw Error(lastError);
  }
}
export async function peerRecords() {
  return serialize(async () => {
    const store = await readStore();
    await project(store);
    await capture(store);
    return store.records;
  });
}
export async function receivePeerRecords(input: unknown) {
  const incoming = z.array(z.unknown()).max(10000).parse(input);
  return serialize(async () => {
    const settings = await getPeerSettings();
    if (!settings.enabled) throw Error("同步已关闭。");
    const store = await readStore();
    await project(store);
    await capture(store);
    const merged = mergeReplicas(store, incoming);
    const next = { ...store, ...merged.state, pending: merged.changed };
    await writeJsonAtomic(storePath(), next);
    await project(next);
  });
}
export async function resolvePeerConflict(input: unknown) {
  const value = z
    .object({ key: z.string().max(260), choice: z.enum(["local", "remote"]) })
    .strict()
    .parse(input);
  return serialize(async () => {
    const settings = await getPeerSettings(),
      store = await readStore();
    await project(store);
    await capture(store);
    const result = resolveReplicaConflict(
        store,
        value.key,
        value.choice,
        settings.deviceId,
      ),
      next = { ...store, ...result.state, pending: [result.record] };
    await writeJsonAtomic(storePath(), next);
    await project(next);
  });
}
const noteUiId = (id: string) =>
  "sync_" + Buffer.from(id).toString("base64url");
export function isPeerNoteId(id: string) {
  return id.startsWith("sync_");
}
function portableNoteId(id: string) {
  if (!/^sync_[a-zA-Z0-9_-]+$/.test(id)) throw Error("同步笔记身份无效。");
  const value = Buffer.from(id.slice(5), "base64url").toString("utf8");
  return portableNoteSchema.shape.id.parse(value);
}
function noteDocument(note: PortableNote): NoteDocument {
  return {
    id: noteUiId(note.id),
    title: note.title,
    content: note.content,
    frontmatter: "",
    relativePath: `同步笔记/${note.title.replace(/[<>:"/\\|?*]/g, "_")}.md`,
    updatedAt: note.updatedAt,
    excerpt: note.content
      .replace(/[#*`>]/g, "")
      .replace(/\s+/g, " ")
      .slice(0, 180),
  };
}
export async function listPeerNotes() {
  return (await readStore()).records
    .filter(
      (record) =>
        record.kind === "note" &&
        !record.deleted &&
        !(record.data as PortableNote).readOnlySource,
    )
    .map((record) => noteDocument(record.data as PortableNote));
}
export async function readPeerNote(id: string) {
  const raw = portableNoteId(id),
    record = (await readStore()).records.find(
      (record) =>
        record.kind === "note" && record.id === raw && !record.deleted,
    );
  return record ? noteDocument(record.data as PortableNote) : null;
}
export async function savePeerNote(input: NoteInput) {
  return serialize(async () => {
    if (!input.id) throw Error("同步笔记不存在。");
    const id = portableNoteId(input.id),
      store = await readStore(),
      settings = await getPeerSettings(),
      previous = store.records.find(
        (record) =>
          record.kind === "note" && record.id === id && !record.deleted,
      );
    if (!previous || (previous.data as PortableNote).readOnlySource)
      throw Error("同步笔记已不存在或只读。");
    const data = portableNoteSchema.parse({
        ...(previous.data as PortableNote),
        title: input.title,
        content: input.content,
        updatedAt: new Date().toISOString(),
      }),
      next = localReplica(previous, "note", id, data, settings.deviceId);
    store.records = store.records
      .filter((record) => recordKey(record) !== recordKey(next))
      .concat(next);
    await writeJsonAtomic(storePath(), store);
    return noteDocument(data);
  });
}
export async function deletePeerNote(id: string) {
  return serialize(async () => {
    const raw = portableNoteId(id),
      store = await readStore(),
      settings = await getPeerSettings(),
      previous = store.records.find(
        (record) => record.kind === "note" && record.id === raw,
      );
    if (!previous || previous.deleted) return;
    if ((previous.data as PortableNote)?.readOnlySource)
      throw Error("原仓库笔记只读。");
    const next = localReplica(
      previous,
      "note",
      raw,
      null,
      settings.deviceId,
      true,
    );
    store.records = store.records
      .filter((record) => recordKey(record) !== recordKey(next))
      .concat(next);
    const entry = await archiveDeletion({ type: "peer-note", note: portableNoteSchema.parse(previous.data) });
    try { await writeJsonAtomic(storePath(), store); }
    catch (error) { await discardRecycleEntry(entry).catch(console.warn); throw error; }
  });
}

export function restorePeerNote(note: PortableNote): Promise<void> {
  return serialize(async () => {
    const store = await readStore();
    const settings = await getPeerSettings();
    const previous = store.records.find(record => record.kind === "note" && record.id === note.id);
    if (previous && !previous.deleted) {
      if (canonical(previous.data) === canonical(note)) return;
      throw new Error("同步笔记已存在，请先处理当前版本。");
    }
    const restored = localReplica(previous, "note", note.id, note, settings.deviceId);
    store.records = store.records.filter(record => recordKey(record) !== recordKey(restored)).concat(restored);
    await writeJsonAtomic(storePath(), store);
  });
}
