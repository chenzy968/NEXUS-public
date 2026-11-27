import { z } from "zod";
import {
  canonical,
  expireReplicaEvents,
  localReplica,
  mergeReplicas,
  peerSettingsSchema,
  recordKey,
  resolveReplicaConflict,
  validateReplica,
  type PeerDevice,
  type PeerSettings,
  type PortableMemory,
  type PortableNote,
  type ReplicaConflict,
  type ReplicaKind,
  type ReplicaRecord,
} from "../../src/shared/replica";
import {
  mobilePlanSchema,
  type MobilePlan,
} from "../../src/shared/mobile-assistant";
import {
  scheduleEventSchema,
  type ScheduleEvent,
} from "../../src/shared/domain";
import { storage } from "./storage";
import type { MobileDocument } from "./attachments";
import { placeAssistantTasks } from "../../src/shared/task-placement";
import { mobileConversationTurnSchema, type MobileConversationTurn } from "../../src/shared/conversation-memory";
export interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  imageIds?: string[];
  documents?: MobileDocument[];
  plan?: MobilePlan;
  applied?: boolean;
  baseVersions?: Record<string, string>;
}
export interface ChatConversation {
  id: string;
  title: string;
  updatedAt: string | null;
  entries: ChatEntry[];
}
export interface MobileSnapshot {
  loaded: boolean;
  welcomePending: boolean;
  records: ReplicaRecord[];
  conflicts: ReplicaConflict[];
  peer: {
    enabled: boolean;
    deviceId: string;
    deviceName: string;
    transport: PeerSettings["transport"];
    tailnet: PeerSettings["tailnet"];
    peers: { id: string; name: string; pairedAt: string }[];
    signaling: PeerSettings["signaling"];
    turn: PeerSettings["turn"];
  };
  ai: { baseUrl: string; model: string; apiKeyConfigured: boolean };
  conversations: ChatConversation[];
  accent: string;
  error?: string;
}
const id = () => crypto.randomUUID();
const conversationKey = (conversationId: string) => "chat:" + conversationId;
const conversationTitle = (entries: ChatEntry[]) =>
  (entries.find((entry) => entry.role === "user") ?? entries[0])?.text.replace(/\s+/g, " ").trim().slice(0, 70) || "对话";

function newAssistantEvent(input: Extract<MobilePlan["actions"][number], { type: "event.create" }>["event"], id: string) {
  const event = scheduleEventSchema.parse({ ...input, id, source: "assistant", autoDelete: input.autoDelete ?? true });
  if (Date.parse(event.endAt) <= Date.parse(event.startAt) || Date.parse(event.startAt) < Date.now() - 60_000) {
    throw Error("新日程时间无效或已经过去，请先调整。");
  }
  return event;
}

const savedScheduleTime = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function readConversations(meta: Record<string, unknown>) {
  return Object.entries(meta).flatMap(([key, value]) => {
    if (!key.startsWith("chat:") || typeof value !== "object" || !value) return [];
    const conversation = value as ChatConversation;
    return key === conversationKey(conversation.id) && typeof conversation.title === "string" &&
      (typeof conversation.updatedAt === "string" || conversation.updatedAt === null) &&
      Array.isArray(conversation.entries) && conversation.entries.length ? [conversation] : [];
  });
}

class MobileStore {
  private value: MobileSnapshot = {
    loaded: false,
    welcomePending: false,
    records: [],
    conflicts: [],
    peer: {
      enabled: false,
      deviceId: id(),
      deviceName: "NEXUS 安卓",
      transport: "tailscale",
      tailnet: { host: "", port: 42831 },
      peers: [],
      signaling: { host: "0.peerjs.com", port: 443, path: "/" },
      turn: { urls: [], username: "", credential: "" },
    },
    ai: {
      baseUrl: "https://api.deepseek.com",
      model: "deepseek-flash",
      apiKeyConfigured: false,
    },
    conversations: [],
    accent: "#002FA7",
  };
  private listeners = new Set<() => void>();
  private dataListeners = new Set<() => void>();
  private chain = Promise.resolve();
  private loading?: Promise<void>;
  private peerChain = Promise.resolve();
  private chatArchive: MobileConversationTurn[] = [];
  chatTurns = (after: number) => this.chatArchive.slice(after, after + 6);
  chatHistory(conversation: ChatConversation): ChatEntry[] {
    const recent = new Set(conversation.entries.map(entry => entry.id));
    const archived: ChatEntry[] = [];
    for (const turn of this.chatArchive) {
      if (turn.conversationId !== conversation.id) continue;
      if (recent.has(turn.id)) {
        if (conversation.entries[0]?.id === turn.id) archived.push({ id: `${turn.id}:user`, role: "user", text: turn.user });
        break;
      }
      archived.push({ id: `${turn.id}:user`, role: "user", text: turn.user }, { id: turn.id, role: "assistant", text: turn.assistant });
    }
    return [...archived, ...conversation.entries];
  }
  snapshot = () => this.value;
  subscribe = (callback: () => void) => {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  };
  onDataChange = (callback: () => void) => {
    this.dataListeners.add(callback);
    return () => this.dataListeners.delete(callback);
  };
  private emit(data = false) {
    for (const listener of this.listeners) listener();
    if (data) for (const listener of this.dataListeners) listener();
  }
  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const job = this.chain.then(operation);
    this.chain = job.then(
      () => undefined,
      () => undefined,
    );
    return job;
  }
  async load() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        const saved = await storage.load(),
          meta = saved.meta,
          deviceId = z.string().uuid().safeParse(meta.deviceId),
          peer = await storage.secret("peer-settings");
        const settings = peer
          ? peerSettingsSchema.parse(JSON.parse(peer))
          : peerSettingsSchema.parse({
              deviceId: deviceId.success
                ? deviceId.data
                : this.value.peer.deviceId,
              deviceName: "NEXUS 安卓",
              transport: "tailscale",
            });
        const ai = z
          .object({
            baseUrl: z.string().url(),
            model: z.string().min(1).max(120),
          })
          .safeParse(meta.ai);
        const conversations = readConversations(meta);
        const legacy = Array.isArray(meta.chat) && meta.chat.length ? meta.chat as ChatEntry[] : null;
        const welcomePending = meta.welcome === "pending" || (meta.welcome !== "done" && !deviceId.success &&
          !peer && !saved.records.length && !conversations.length && !legacy);
        const migration: Record<string, unknown> = {deviceId: settings.deviceId, welcome: welcomePending ? "pending" : "done"};
        if (legacy) {
          const conversation = { id: id(), title: conversationTitle(legacy), updatedAt: null, entries: legacy };
          conversations.push(conversation);
          migration[conversationKey(conversation.id)] = conversation;
          migration.chat = [];
        }
        const archived = Object.entries(meta).filter(([key]) => /^chat-turn:\d+$/.test(key))
          .map(([, value]) => mobileConversationTurnSchema.parse(value)).sort((a, b) => a.sequence - b.sequence);
        if (meta.chatArchiveVersion !== 1) {
          for (const conversation of conversations.slice().sort((a, b) => (a.updatedAt ?? "").localeCompare(b.updatedAt ?? ""))) {
            for (const [index, reply] of conversation.entries.entries()) {
              const user = conversation.entries[index - 1];
              if (reply.role !== "assistant" || user?.role !== "user") continue;
              const turn = mobileConversationTurnSchema.safeParse({
                id: reply.id, conversationId: conversation.id, at: conversation.updatedAt ?? "1970-01-01T00:00:00.000Z",
                user: user.text, assistant: reply.text, sequence: archived.length + 1,
              });
              if (!turn.success) continue;
              archived.push(turn.data);
              migration[`chat-turn:${turn.data.sequence}`] = turn.data;
            }
          }
          migration.chatArchiveVersion = 1;
        }
        await storage.write({ meta: migration });
        this.chatArchive = archived;
        this.value = {
          ...this.value,
          loaded: true,
          welcomePending,
          records: saved.records.map(validateReplica),
          conflicts: saved.conflicts ?? [],
          peer: this.publicPeer(settings),
          ai: {
            ...(ai.success ? ai.data : this.value.ai),
            apiKeyConfigured: !!(await storage.secret("ai-key")),
          },
          conversations,
          accent:
            typeof meta.accent === "string" &&
            /^#[a-f\d]{6}$/i.test(meta.accent)
              ? meta.accent
              : this.value.accent,
        };
        await this.expire();
        this.emit();
      } catch (error) {
        this.value = {
          ...this.value,
          loaded: true,
          error:
            error instanceof Error
              ? error.message
              : "本地数据无法读取，原数据未覆盖。",
        };
        this.emit();
      }
    })();
    return this.loading;
  }
  completeWelcome() {
    return this.serialize(async () => {
      if (!this.value.welcomePending) return;
      await storage.write({meta:{welcome:"done"}});
      this.value = {...this.value, welcomePending:false};
      this.emit();
    });
  }
  private publicPeer(settings: PeerSettings) {
    return {
      ...settings,
      peers: settings.peers.map(({ secret: _, ...peer }) => peer),
      turn: {
        ...settings.turn,
        credential: settings.turn.credential ? "已保存" : "",
      },
    };
  }
  private async readPeerSettings(): Promise<PeerSettings> {
    const raw = await storage.secret("peer-settings");
    return raw
      ? peerSettingsSchema.parse(JSON.parse(raw))
      : peerSettingsSchema.parse({ ...this.value.peer, peers: [] });
  }
  async peerSettings(): Promise<PeerSettings> {
    await this.peerChain;
    return this.readPeerSettings();
  }
  private updatePeers(work: (current: PeerSettings) => PeerSettings) {
    const job = this.peerChain.then(async () => {
      const next = peerSettingsSchema.parse(
        work(await this.readPeerSettings()),
      );
      await storage.setSecret("peer-settings", JSON.stringify(next));
      this.value = { ...this.value, peer: this.publicPeer(next) };
      this.emit();
    });
    this.peerChain = job.then(
      () => undefined,
      () => undefined,
    );
    return job;
  }
  savePeer(patch: Partial<Omit<PeerSettings, "deviceId" | "peers">>) {
    return this.updatePeers((current) => ({ ...current, ...patch }));
  }
  trust(peer: PeerDevice) {
    return this.updatePeers((current) => {
      const peers = current.peers.filter((value) => value.id !== peer.id);
      if (peers.length >= 20) throw Error("配对设备已达上限。");
      return { ...current, peers: [...peers, peer] };
    });
  }
  unpair(deviceId: string) {
    return this.updatePeers((current) => ({
      ...current,
      peers: current.peers.filter((peer) => peer.id !== deviceId),
    }));
  }
  async saveAi(baseUrl: string, model: string, key: string, clear = false) {
    const url = new URL(baseUrl.trim());
    if (
      url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      )
    )
      throw Error("模型服务请使用 HTTPS。");
    if (url.username || url.password || url.search || url.hash)
      throw Error("服务地址不能包含账号或查询参数。");
    if (!model.trim() || model.length > 120) throw Error("请填写模型名称。");
    if (new URL(this.value.ai.baseUrl).origin !== url.origin || clear)
      await storage.setSecret("ai-key", null);
    if (key.trim()) await storage.setSecret("ai-key", key.trim());
    const ai = {
      baseUrl: url.toString().replace(/\/+$/, ""),
      model: model.trim(),
    };
    await storage.write({ meta: { ai } });
    this.value = {
      ...this.value,
      ai: { ...ai, apiKeyConfigured: !!(await storage.secret("ai-key")) },
    };
    this.emit();
  }
  apiKey() {
    return storage.secret("ai-key");
  }
  async accent(color: string) {
    if (!/^#[a-f\d]{6}$/i.test(color)) throw Error("颜色无效。");
    await storage.write({ meta: { accent: color } });
    this.value = { ...this.value, accent: color };
    this.emit();
  }
  async put(
    kind: ReplicaKind,
    recordId: string,
    data: unknown,
    deleted = false,
    expectedClock?: string,
  ) {
    return this.serialize(async () => {
      let key = recordKey({ kind, id: recordId }),
        previous = this.value.records.find(
          (record) => recordKey(record) === key,
        );
      if (
        expectedClock !== undefined &&
        canonical(previous?.clock) !== expectedClock
      )
        throw Error(
          "这条内容已在另一端更新。草稿仍保留，请重新打开记录后再修改。",
        );
      if (kind === "note" && (previous?.data as PortableNote)?.readOnlySource) {
        if (deleted)
          throw Error("原仓库笔记只读，可以编辑后另存为 NEXUS 笔记。");
        recordId = id();
        data = {
          ...(data as PortableNote),
          id: recordId,
          readOnlySource: false,
        };
        key = recordKey({ kind, id: recordId });
        previous = undefined;
      }
      if (
        previous?.deleted === deleted &&
        canonical(previous.data) === canonical(data)
      )
        return;
      const next = localReplica(
        previous,
        kind,
        recordId,
        data,
        this.value.peer.deviceId,
        deleted,
      );
      await storage.write({ records: [next] });
      this.value = {
        ...this.value,
        records: [
          ...this.value.records.filter((record) => recordKey(record) !== key),
          next,
        ],
      };
      this.emit(true);
    });
  }
  async saveEvents(
    events: ScheduleEvent[],
    expected: Record<string, string> = {},
  ) {
    return this.serialize(async () => {
      const changed = events.map((input) => {
          const event = scheduleEventSchema.parse(input),
            previous = this.value.records.find(
              (record) => record.kind === "event" && record.id === event.id,
            );
          if (
            expected[event.id] !== undefined &&
            canonical(previous?.clock) !== expected[event.id]
          )
            throw Error("相关安排已在另一端更新，请重新打开后再修改。");
          return localReplica(
            previous,
            "event",
            event.id,
            event,
            this.value.peer.deviceId,
          );
        }),
        keys = new Set(changed.map(recordKey));
      await storage.write({ records: changed });
      this.value = {
        ...this.value,
        records: [
          ...this.value.records.filter(
            (record) => !keys.has(recordKey(record)),
          ),
          ...changed,
        ],
      };
      this.emit(true);
    });
  }
  async receive(incoming: unknown[]) {
    return this.serialize(async () => {
      const merged = mergeReplicas(this.value, incoming);
      await storage.write({
        records: merged.changed,
        conflicts: merged.state.conflicts,
      });
      this.value = { ...this.value, ...merged.state };
      this.emit(merged.changed.length > 0);
    });
  }
  async resolveConflict(key: string, choice: "local" | "remote") {
    return this.serialize(async () => {
      const result = resolveReplicaConflict(
        this.value,
        key,
        choice,
        this.value.peer.deviceId,
      );
      await storage.write({
        records: [result.record],
        conflicts: result.state.conflicts,
      });
      this.value = { ...this.value, ...result.state };
      this.emit(true);
    });
  }
  async expire() {
    return this.serialize(async () => {
      const result = expireReplicaEvents(this.value, this.value.peer.deviceId);
      if (!result.changed.length) return;
      await storage.write({ records: result.changed });
      this.value = { ...this.value, ...result.state };
      this.emit(true);
    });
  }
  records<T>(kind: ReplicaKind): T[] {
    return this.value.records
      .filter((record) => record.kind === kind && !record.deleted)
      .map((record) => record.data as T);
  }
  async appendChat(conversationId: string, entry: ChatEntry, user?: ChatEntry, directSchedule = false) {
    return this.serialize(async () => {
      const previous = this.value.conversations.find((conversation) => conversation.id === conversationId);
      if (previous?.entries.some(message => message.id === entry.id)) return false;
      const created: ReplicaRecord[] = [];
      if (directSchedule && entry.plan) {
        try {
          const actions = mobilePlanSchema.parse(entry.plan).actions;
          const inputs = actions.map(action => {
            if (action.type !== "event.create") throw Error("操作需要确认。");
            return action.event;
          });
          const routines = this.records<PortableMemory>("memory")
            .filter(memory => !/推断|inferred/i.test(memory.sourceLabel))
            .map(memory => ({ title: memory.title, content: memory.content.split(/\n\n(?:> 原话依据|<!-- nexus-sync-source)/)[0], at: memory.confirmedAt }));
          const tasks = placeAssistantTasks(inputs, this.records<ScheduleEvent>("event"), routines, Date.now(), true);
          const events = tasks.map(task => newAssistantEvent(task, id()));
          for (const event of events) {
            created.push(localReplica(undefined, "event", event.id, event, this.value.peer.deviceId));
          }
          if (events.length) entry = { ...entry, applied: true, text: [
            `已添加 ${events.length} 项日程。`,
            ...events.map(event => `${event.title} · ${savedScheduleTime.format(new Date(event.startAt))}–${new Date(event.endAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}${event.tentative ? "（暂定）" : ""}`),
          ].join("\n") };
        } catch (error) {
          created.length = 0;
          entry = { ...entry, text: error instanceof Error ? error.message : "日程需要调整后保存。" };
        }
      }
      const entries = [...(previous?.entries ?? []), { ...entry, text: entry.text.slice(0, 6000) }]
        .slice(-24)
        .map((message, index, messages) => index < messages.length - 8
          ? { ...message, plan: undefined, baseVersions: undefined }
          : message);
      const conversation = {
        id: conversationId,
        title: previous?.title ?? conversationTitle(entries),
        updatedAt: new Date().toISOString(),
        entries,
      };
      const meta: Record<string, unknown> = { [conversationKey(conversationId)]: conversation };
      const turn = entry.role === "assistant" && user ? mobileConversationTurnSchema.parse({
        id: entry.id, conversationId, at: conversation.updatedAt, user: user.text, assistant: entry.text,
        sequence: this.chatArchive.length + 1,
      }) : undefined;
      if (turn) meta[`chat-turn:${turn.sequence}`] = turn;
      await storage.write({ meta, ...(created.length && { records: created }) });
      if (turn) this.chatArchive.push(turn);
      this.value = {
        ...this.value,
        records: created.length ? [...this.value.records, ...created] : this.value.records,
        conversations: [conversation, ...this.value.conversations.filter((value) => value.id !== conversationId)],
      };
      this.emit(!!turn);
      return created.length > 0;
    });
  }
  async apply(
    plan: MobilePlan,
    conversationId: string,
    messageId: string,
    keepMemories: boolean,
    imageIds: string[],
  ) {
    return this.serialize(async () => {
      plan = mobilePlanSchema.parse(plan);
      const conversation = this.value.conversations.find((entry) => entry.id === conversationId);
      const message = conversation?.entries.find((entry) => entry.id === messageId);
      if (!conversation || !message || message.applied)
        throw Error("这组操作已经执行或已失效。");
      for (const [key, version] of Object.entries(message.baseVersions ?? {})) {
        const current = this.value.records.find(
          (record) => recordKey(record) === key,
        );
        if (canonical(current?.clock) !== version)
          throw Error("相关内容已在另一端修改，请让助手重新生成方案。");
      }
      let records = [...this.value.records];
      const changed: ReplicaRecord[] = [];
      const set = (
        kind: ReplicaKind,
        id: string,
        data: unknown,
        deleted = false,
      ) => {
        const key = recordKey({ kind, id }),
          previous = records.find((record) => recordKey(record) === key),
          next = localReplica(
            previous,
            kind,
            id,
            data,
            this.value.peer.deviceId,
            deleted,
          );
        records = records
          .filter((record) => recordKey(record) !== key)
          .concat(next);
        changed.push(next);
      };
      for (const action of plan.actions) {
        if (action.type === "event.create") {
          const event = newAssistantEvent(action.event, id());
          set("event", event.id, event);
        } else if (
          action.type === "event.update" ||
          action.type === "event.delete"
        ) {
          const current = records.find(
            (record) =>
              record.kind === "event" &&
              record.id === action.id &&
              !record.deleted,
          );
          if (!current) throw Error("要修改的日程已不存在。");
          const before = current.data as ScheduleEvent;
          if (action.type === "event.delete")
            set("event", before.id, null, true);
          else {
            const event = scheduleEventSchema.parse({
              ...before,
              ...action.changes,
            });
            if (
              Date.parse(event.endAt) <= Date.parse(event.startAt) ||
              (event.timetableCourseId && event.autoDelete) ||
              (action.changes.lightCourse !== undefined && !event.timetableCourseId)
            )
              throw Error("日程修改无效。");
            set("event", event.id, event);
          }
        } else if (action.type === "note.create") {
          const note: PortableNote = {
            id: id(),
            title: action.title,
            content: action.content,
            updatedAt: new Date().toISOString(),
          };
          set("note", note.id, note);
        } else if (action.type === "memory.update" || action.type === "memory.delete") {
          const current = records.find((record) =>
            record.kind === "memory" && record.id === action.id && !record.deleted,
          );
          if (!current) throw Error("要修改的记忆已不存在。");
          if (action.type === "memory.delete") set("memory", action.id, null, true);
          else {
            const before = current.data as PortableMemory;
            set("memory", action.id, {
              ...before,
              title: action.title,
              content: action.content,
              evidence: action.evidence,
              sourceLabel: "本次对话，经用户确认",
              sourceImageId: imageIds[0],
              confirmedAt: new Date().toISOString(),
              mentions: Math.min(100000, before.mentions + 1),
            });
          }
        } else {
          const current = records.find(
            (record) =>
              record.kind === "note" &&
              record.id === action.id &&
              !record.deleted,
          );
          if (!current) throw Error("要修改的笔记已不存在。");
          const before = current.data as PortableNote;
          if (action.type === "note.delete") {
            if (before.readOnlySource)
              throw Error("原仓库笔记只读，不能从手机删除。");
            set("note", action.id, null, true);
          } else {
            const noteId = before.readOnlySource ? id() : action.id;
            set("note", noteId, {
              ...before,
              id: noteId,
              readOnlySource: false,
              title: action.title,
              content: action.content,
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }
      if (keepMemories)
        for (const candidate of plan.memories) {
          const existing = records.find(
              (record) =>
                record.kind === "memory" &&
                !record.deleted &&
                (record.data as PortableMemory).title === candidate.title,
            ),
            before = existing?.data as PortableMemory | undefined,
            recordId = before?.id ?? id();
          const memory: PortableMemory = {
            id: recordId,
            title: candidate.title,
            content: candidate.content,
            evidence: candidate.evidence,
            sourceLabel: imageIds.length
              ? "图片内容与本次对话，经用户确认"
              : "本次对话，经用户确认",
            ...(imageIds[0] ? { sourceImageId: imageIds[0] } : {}),
            confirmedAt: new Date().toISOString(),
            mentions: (before?.mentions ?? 0) + 1,
          };
          set("memory", recordId, memory);
        }
      const entries = conversation.entries.map((message) =>
        message.id === messageId ? { ...message, applied: true } : message,
      );
      const updated = { ...conversation, entries };
      await storage.write({ records: changed, meta: { [conversationKey(conversationId)]: updated } });
      this.value = {
        ...this.value, records,
        conversations: this.value.conversations.map((entry) => entry.id === conversationId ? updated : entry),
      };
      this.emit(true);
    });
  }
}
export const mobileStore = new MobileStore();
