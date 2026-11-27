import type { SyncConnection, SyncPeer } from "./sync-link.ts";
import { z } from "zod";
import { focusSyncMessageSchema, focusSyncRenewalMs, focusSyncRequest } from "./focus-sync.ts";
import { chatSyncBatchSchema, chatSyncRequest, chatSyncSequence, type MobileConversationTurn } from "./conversation-memory.ts";
import {
  changesForManifest,
  clockSchema,
  compareClocks,
  decryptPeer,
  deviceIdSchema,
  encryptPeer,
  peerDeviceSchema,
  peerSettingsSchema,
  randomSecret,
  recordKey,
  type PeerDevice,
  type PeerInvite,
  type PeerSettings,
  type ReplicaRecord,
} from "./replica.ts";

export interface PeerSyncStore {
  settings(): Promise<PeerSettings>;
  invites(): Promise<PeerInvite[]>;
  trust(peer: PeerDevice): Promise<void>;
  records(): Promise<ReplicaRecord[]>;
  receive(records: unknown[]): Promise<void>;
  onChange(callback: () => void): () => void;
  focusLease?(): Promise<number>;
  onFocusChange?(callback: () => void): () => void;
  receiveFocus?(peerId: string, remainingMs: number): void;
  chatCursor?(peerId: string): Promise<number>;
  receiveChats?(peerId: string, after: number, turns: MobileConversationTurn[]): Promise<void>;
  chatTurns?(after: number): MobileConversationTurn[];
}
export interface PeerSyncStatus {
  state: "off" | "connecting" | "ready" | "error";
  message: string;
  peers: {
    id: string;
    name: string;
    connected: boolean;
    transport?: string;
    lastSync?: string;
  }[];
}
interface Session {
  conn: SyncConnection;
  challenge: string;
  secret: string;
  peer?: PeerDevice;
  authenticated: boolean;
  out: number;
  incoming: number;
  sendChain: Promise<void>;
  receiveChain: Promise<void>;
  applyChain: Promise<void>;
  pending: unknown[];
  flushTimer?: ReturnType<typeof setTimeout>;
  chunks: Map<
    string,
    { parts: string[]; size: number; total: number; created: number }
  >;
  manifest?: {
    id: string;
    pages: { key: string; clock: Record<string, number> }[][];
    total: number;
  };
  timer?: ReturnType<typeof setTimeout>;
  disconnectTimer?: ReturnType<typeof setTimeout>;
  initiator: boolean;
  focusSubscribed?: boolean;
  focusRevision?: number;
  chatAfter?: number;
  sendingChats?: boolean;
}
const encryptedSchema = z
  .object({
    type: z.literal("encrypted"),
    sequence: z.number().int().min(1).max(10000000),
    packet: z.object({ iv: z.string(), data: z.string() }).strict(),
  })
  .strict();
export class PeerSync {
  private peer: SyncPeer | null = null;
  private sessions = new Map<string, Session>();
  private stopChanges?: () => void;
  private stopFocusChanges?: () => void;
  private focusRenewal?: ReturnType<typeof setInterval>;
  private retry?: ReturnType<typeof setTimeout>;
  private manifestTimer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private generation = 0;
  private settings: PeerSettings | null = null;
  private invite?: PeerInvite;
  private status: PeerSyncStatus = {
    state: "off",
    message: "同步未开启",
    peers: [],
  };
  private store: PeerSyncStore;
  private report: (status: PeerSyncStatus) => void;
  private tailnetFactory?: (settings: PeerSettings) => Promise<SyncPeer>;
  constructor(
    store: PeerSyncStore,
    report: (status: PeerSyncStatus) => void,
    tailnetFactory?: (settings: PeerSettings) => Promise<SyncPeer>,
  ) {
    this.store = store;
    this.report = report;
    this.tailnetFactory = tailnetFactory;
  }
  private emit(state: PeerSyncStatus["state"], message: string) {
    this.status = {
      ...this.status,
      state,
      message,
      peers: (this.settings?.peers ?? []).map((peer) => {
        const old = this.status.peers.find((value) => value.id === peer.id);
        return {
          ...old,
          id: peer.id,
          name: peer.name,
          connected: this.sessions.get(peer.id)?.authenticated ?? false,
        };
      }),
    };
    this.report(this.status);
  }
  async start() {
    const generation = ++this.generation;
    this.stopped = false;
    this.settings = peerSettingsSchema.parse(await this.store.settings());
    if (generation !== this.generation || this.stopped) return;
    if (!this.settings.enabled) {
      this.emit("off", "同步未开启");
      return;
    }
    const settings = this.settings,
      iceServers: RTCIceServer[] = [
        { urls: "stun:stun.cloudflare.com:3478" },
        { urls: "stun:stun.l.google.com:19302" },
      ];
    if (settings.turn.urls.length)
      iceServers.push({
        urls: settings.turn.urls,
        username: settings.turn.username,
        credential: settings.turn.credential,
      });
    this.emit(
      "connecting",
      settings.transport === "tailscale"
        ? "正在启动 Tailscale 同步"
        : "正在连接设备协调服务",
    );
    let next: SyncPeer;
    if (settings.transport === "tailscale") {
      if (!this.tailnetFactory) throw Error("此环境不支持 Tailscale 同步");
      next = await this.tailnetFactory(settings);
    } else {
      const { Peer } = await import("peerjs");
      if (generation !== this.generation || this.stopped) return;
      next = new Peer(settings.deviceId, {
        host: settings.signaling.host,
        port: settings.signaling.port,
        path: settings.signaling.path,
        secure: true,
        debug: 0,
        config: { iceServers, iceCandidatePoolSize: 2 },
      }) as unknown as SyncPeer;
    }
    if (generation !== this.generation || this.stopped) {
      next.destroy();
      return;
    }
    this.peer = next;
    const active = () => !this.stopped && generation === this.generation;
    this.peer.on("open", () => {
      if (!active()) return;
      this.emit(
        "ready",
        settings.transport === "tailscale"
          ? "Tailscale 同步已就绪"
          : "等待已配对设备上线",
      );
      this.connectKnown();
    });
    this.peer.on("connection", (conn) =>
      active() ? this.bind(conn, false) : conn.close(),
    );
    this.peer.on("disconnected", () => {
      if (!active()) return;
      this.emit("connecting", "协调服务已断开，稍后自动重连");
      this.retry = setTimeout(() => {
        if (!active()) return;
        try {
          this.peer?.reconnect();
        } catch {
          this.emit("error", "协调服务连接失败，请检查网络与服务地址。");
        }
      }, 5000);
    });
    this.peer.on("error", (error) => {
      if (!active()) return;
      this.handlePeerError(error);
    });
    this.stopChanges = this.store.onChange(() => {
      clearTimeout(this.manifestTimer);
      this.manifestTimer = setTimeout(() => {
        for (const session of this.sessions.values())
          if (session.authenticated)
            void Promise.all([this.sendManifest(session), this.sendChats(session)]).catch(() => {
              if (this.retire(session))
                this.emit("error", "同步发送失败，稍后重连。");
            });
      }, 500);
    });
    if (this.store.focusLease) {
      const refreshFocus = () => {
        for (const session of this.sessions.values())
          if (session.focusSubscribed) void this.sendFocus(session).catch(() => this.retire(session));
      };
      this.stopFocusChanges = this.store.onFocusChange?.(refreshFocus);
      this.focusRenewal = setInterval(refreshFocus, focusSyncRenewalMs);
    }
  }
  private handlePeerError(error: { type?: string; message: string }) {
    // PeerJS does not emit `close` for a data channel that never opened.
    if (error.type === "peer-unavailable")
      for (const session of this.sessions.values()) {
        if (
          !session.authenticated &&
          error.message.endsWith(" " + session.conn.peer)
        )
          this.retire(session);
      }
    this.emit(
      "error",
      error.type === "unavailable-id"
        ? "此设备身份正在使用，请关闭重复运行的实例。"
        : this.settings?.transport === "tailscale"
          ? error.message
          : error.type === "peer-unavailable"
            ? "对方设备暂未上线，保留本地数据并等待重连。"
            : "协调服务连接失败，稍后重试。",
    );
    this.scheduleReconnect();
  }
  async refresh() {
    this.settings = peerSettingsSchema.parse(await this.store.settings());
    this.connectKnown();
    this.emit(this.status.state, this.status.message);
  }
  async pair(invite: PeerInvite) {
    if (!this.peer || !this.settings?.enabled) throw Error("请先开启同步。");
    if (this.settings.transport === "tailscale" && !invite.endpoint)
      throw Error("请在电脑选择 Tailscale 同步后重新生成口令。");
    if (this.settings.transport !== "tailscale" && invite.endpoint)
      throw Error("请先选择 Tailscale 同步。");
    if (invite.deviceId === this.settings.deviceId)
      throw Error("不能与本机配对。");
    this.invite = invite;
    this.connect(invite.deviceId);
  }
  private connectKnown() {
    if (!this.peer?.open || !this.settings) return;
    for (const peer of this.settings.peers)
      if (
        (this.settings.transport === "tailscale"
          ? !!peer.endpoint
          : this.settings.deviceId < peer.id) &&
        !this.sessions.has(peer.id)
      )
        this.connect(peer.id);
    if (this.invite && this.invite.expiresAt <= Date.now())
      this.invite = undefined;
    if (this.invite && !this.sessions.has(this.invite.deviceId))
      this.connect(this.invite.deviceId);
  }
  private connect(id: string) {
    if (!this.peer?.open || this.sessions.has(id)) return;
    const conn = this.peer.connect(id, {
      reliable: true,
      serialization: "json",
      endpoint:
        this.invite?.deviceId === id
          ? this.invite.endpoint
          : this.settings?.peers.find((peer) => peer.id === id)?.endpoint,
    });
    this.bind(conn, true);
  }
  private scheduleReconnect() {
    if (this.stopped) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => {
      void this.sync()
        .catch(() => undefined)
        .finally(() => this.scheduleReconnect());
    }, 15000);
  }
  private retire(session: Session, reconnect = true): boolean {
    if (this.sessions.get(session.conn.peer) !== session) return false;
    this.sessions.delete(session.conn.peer);
    if (session.authenticated) this.store.receiveFocus?.(session.conn.peer, 0);
    clearTimeout(session.timer);
    clearTimeout(session.disconnectTimer);
    clearTimeout(session.flushTimer);
    if (session.pending.length)
      void this.flush(session).catch(() =>
        this.emit("error", "接收到的同步内容无法保存，本地原数据已保留。"),
      );
    try {
      session.conn.close();
    } catch {}
    if (reconnect) this.scheduleReconnect();
    return true;
  }
  private bind(conn: SyncConnection, initiator: boolean) {
    if (
      !this.settings ||
      !deviceIdSchema.safeParse(conn.peer).success ||
      this.sessions.has(conn.peer) ||
      this.sessions.size >= 24
    ) {
      conn.close();
      return;
    }
    const session: Session = {
      conn,
      challenge: randomSecret(),
      secret: "",
      authenticated: false,
      out: 0,
      incoming: 0,
      sendChain: Promise.resolve(),
      receiveChain: Promise.resolve(),
      applyChain: Promise.resolve(),
      pending: [],
      chunks: new Map(),
      initiator,
    };
    this.sessions.set(conn.peer, session);
    session.timer = setTimeout(() => {
      if (!session.authenticated) {
        const opened = conn.open;
        if (this.retire(session))
          this.emit(
            "error",
            opened
              ? "设备认证超时，请检查配对。"
              : "设备连接超时，稍后自动重试；仍失败时检查网络或中继。",
          );
      }
    }, 30000);
    conn.on("open", () => {
      if (!initiator)
        void Promise.resolve(
          conn.send({
            type: "challenge",
            challenge: session.challenge,
            deviceId: this.settings!.deviceId,
          }),
        ).catch(() => this.retire(session));
    });
    conn.on("data", (data) => {
      session.receiveChain = session.receiveChain
        .then(() => this.process(session, data))
        .catch(() => {
          if (this.retire(session))
            this.emit("error", "设备校验或同步数据校验失败，未接受这次数据。");
        });
    });
    conn.on("close", () => {
      if (!this.retire(session)) return;
      this.emit(
        this.status.state === "off" ? "off" : "ready",
        "连接已断开，本地数据仍可使用",
      );
    });
    conn.on("error", () => {
      if (this.retire(session))
        this.emit("error", "设备连接失败，稍后自动重试。");
    });
    conn.on("iceStateChanged", (state) => {
      clearTimeout(session.disconnectTimer);
      if (state === "disconnected")
        session.disconnectTimer = setTimeout(() => {
          if (this.retire(session))
            this.emit("connecting", "网络连接已中断，正在重新连接。");
        }, 12000);
    });
  }
  private async process(session: Session, raw: unknown) {
    if (
      this.stopped ||
      !this.settings ||
      this.sessions.get(session.conn.peer) !== session
    )
      return;
    const type = (raw as { type?: string })?.type;
    if (type === "challenge") {
      if (!session.initiator || session.authenticated) return;
      const challenge = z
        .object({
          type: z.literal("challenge"),
          challenge: z.string().regex(/^[\w-]{43}$/),
          deviceId: deviceIdSchema,
        })
        .strict()
        .parse(raw);
      if (challenge.deviceId !== session.conn.peer) throw Error("身份不符");
      session.challenge = challenge.challenge;
      const peer = this.settings.peers.find(
          (peer) => peer.id === session.conn.peer,
        ),
        invite =
          this.invite?.deviceId === session.conn.peer ? this.invite : undefined;
      session.secret = peer?.secret ?? invite?.secret ?? "";
      if (!session.secret) throw Error("设备尚未配对");
      const proof = await encryptPeer(
        session.secret,
        {
          deviceId: this.settings.deviceId,
          name: this.settings.deviceName,
          challenge: session.challenge,
        },
        "NEXUS-auth-v1",
      );
      await session.conn.send({ type: "auth", packet: proof });
      return;
    }
    if (type === "auth") {
      if (session.initiator || session.authenticated) throw Error("重复认证");
      const packet = z
        .object({ type: z.literal("auth"), packet: z.unknown() })
        .strict()
        .parse(raw).packet;
      const trusted = this.settings.peers.find(
          (peer) => peer.id === session.conn.peer,
        ),
        invites = (await this.store.invites()).filter(
          (invite) => invite.expiresAt > Date.now(),
        );
      let identity:
        | { deviceId: string; name: string; challenge: string }
        | undefined;
      for (const secret of trusted
        ? [trusted.secret]
        : invites.map((invite) => invite.secret)) {
        try {
          const value = z
            .object({
              deviceId: deviceIdSchema,
              name: z.string().trim().min(1).max(80),
              challenge: z.string(),
            })
            .strict()
            .parse(await decryptPeer(secret, packet, "NEXUS-auth-v1"));
          if (
            value.challenge === session.challenge &&
            value.deviceId === session.conn.peer
          ) {
            identity = value;
            session.secret = secret;
            break;
          }
        } catch {}
      }
      if (!identity) throw Error("认证失败");
      session.peer = peerDeviceSchema.parse({
        id: identity.deviceId,
        name: identity.name,
        secret: session.secret,
        pairedAt: trusted?.pairedAt ?? new Date().toISOString(),
      });
      await this.store.trust(session.peer);
      this.settings = await this.store.settings();
      session.authenticated = true;
      clearTimeout(session.timer);
      await this.send(session, {
        type: "ready",
        name: this.settings.deviceName,
      });
      await this.requestFocus(session);
      await this.requestChats(session);
      await this.sendManifest(session);
      this.emit("ready", "已建立加密连接");
      return;
    }
    if (type === "encrypted") {
      const message = encryptedSchema.parse(raw);
      if (message.sequence <= session.incoming) throw Error("重复消息");
      const value = (await decryptPeer(
        session.secret,
        message.packet,
        `${session.challenge}|${session.conn.peer}|${this.settings.deviceId}|${message.sequence}`,
      )) as { type?: string };
      session.incoming = message.sequence;
      if (
        value.type === "ready" &&
        session.initiator &&
        !session.authenticated
      ) {
        const ready = z
          .object({ type: z.literal("ready"), name: z.string().min(1).max(80) })
          .strict()
          .parse(value);
        const existing = this.settings.peers.find(
          (peer) => peer.id === session.conn.peer,
        );
        session.peer = {
          id: session.conn.peer,
          name: ready.name,
          secret: session.secret,
          pairedAt: existing?.pairedAt ?? new Date().toISOString(),
          endpoint:
            this.invite?.deviceId === session.conn.peer
              ? this.invite.endpoint
              : existing?.endpoint,
        };
        await this.store.trust(session.peer);
        this.settings = await this.store.settings();
        session.authenticated = true;
        this.invite = undefined;
        clearTimeout(session.timer);
        await this.requestFocus(session);
        await this.requestChats(session);
        await this.sendManifest(session);
        this.emit("ready", "已建立加密连接");
        return;
      }
      if (!session.authenticated) throw Error("未认证");
      if (value.type === "focus-dnd" && this.store.receiveFocus) {
        const { remainingMs } = focusSyncMessageSchema.parse(value);
        this.store.receiveFocus(session.conn.peer, remainingMs);
        return;
      }
      if (value.type === "conversation-turns" && this.store.receiveChats) {
        const batch = chatSyncBatchSchema.parse(value);
        if (batch.turns.some((turn, index) => turn.sequence !== batch.after + index + 1)) throw Error("会话同步序号无效");
        await this.store.receiveChats(session.conn.peer, batch.after, batch.turns);
        await this.requestChats(session);
        return;
      }
      if (value.type === "manifest") {
        const manifest = z
          .object({
            type: z.literal("manifest"),
            id: z.string().uuid(),
            index: z.number().int().min(0).max(99),
            total: z.number().int().min(1).max(100),
            entries: z
              .array(
                z
                  .object({ key: z.string().max(260), clock: clockSchema })
                  .strict(),
              )
              .max(100),
          })
          .strict()
          .parse(value);
        if (manifest.index >= manifest.total) throw Error("索引分页无效");
        if (session.manifest?.id !== manifest.id)
          session.manifest = {
            id: manifest.id,
            pages: [],
            total: manifest.total,
          };
        const batch = session.manifest;
        if (batch.total !== manifest.total || batch.pages[manifest.index])
          throw Error("索引分页重复");
        batch.pages[manifest.index] = manifest.entries;
        if (batch.pages.filter(Boolean).length === batch.total) {
          session.manifest = undefined;
          const local = await this.store.records(),
            entries = batch.pages.flat(),
            byKey = new Map(local.map((record) => [recordKey(record), record])),
            needed = entries
              .filter((entry) => {
                const record = byKey.get(entry.key);
                return (
                  !record ||
                  ["newer", "concurrent"].includes(
                    compareClocks(entry.clock, record.clock),
                  )
                );
              })
              .map((entry) => entry.key);
          for (let index = 0; index < needed.length; index += 100)
            await this.send(session, {
              type: "request",
              keys: needed.slice(index, index + 100),
            });
          const changed = changesForManifest(local, entries);
          for (const record of changed) await this.sendRecord(session, record);
          await this.transport(session);
        }
        return;
      }
      if (value.type === "request") {
        const request = z
            .object({
              type: z.literal("request"),
              keys: z.array(z.string().max(260)).max(100),
            })
            .strict()
            .parse(value),
          keys = new Set(request.keys);
        // Older peers ignore unknown record keys. Only a subscriber gets the new frame.
        if (keys.delete(focusSyncRequest) && this.store.focusLease) {
          session.focusSubscribed = true;
          await this.sendFocus(session);
        }
        if (this.store.chatTurns) {
          const chatKey = [...keys].find(key => key.startsWith(chatSyncRequest));
          if (chatKey) {
            keys.delete(chatKey);
            session.chatAfter = chatSyncSequence.parse(Number(chatKey.slice(chatSyncRequest.length)));
            await this.sendChats(session);
          }
        }
        if (!keys.size) return;
        for (const record of await this.store.records())
          if (keys.has(recordKey(record)))
            await this.sendRecord(session, record);
        return;
      }
      if (value.type === "chunk") {
        const chunk = z
          .object({
            type: z.literal("chunk"),
            id: z.string().uuid(),
            index: z.number().int().min(0),
            total: z.number().int().min(1).max(100),
            text: z.string().max(16000),
          })
          .strict()
          .parse(value);
        if (chunk.index >= chunk.total) throw Error("分片无效");
        for (const [id, entry] of session.chunks)
          if (Date.now() - entry.created > 30000) session.chunks.delete(id);
        let entry = session.chunks.get(chunk.id);
        if (!entry) {
          if (session.chunks.size >= 4) throw Error("分片过多");
          entry = {
            parts: [],
            size: 0,
            total: chunk.total,
            created: Date.now(),
          };
          session.chunks.set(chunk.id, entry);
        }
        if (
          entry.total !== chunk.total ||
          entry.parts[chunk.index] !== undefined
        )
          throw Error("分片冲突");
        entry.parts[chunk.index] = chunk.text;
        entry.size += chunk.text.length;
        if (entry.size > 1_000_000) throw Error("记录过大");
        if (
          entry.parts.filter((part) => part !== undefined).length ===
          entry.total
        ) {
          session.chunks.delete(chunk.id);
          session.pending.push(JSON.parse(entry.parts.join("")));
          clearTimeout(session.flushTimer);
          if (session.pending.length >= 20) await this.flush(session);
          else
            session.flushTimer = setTimeout(
              () =>
                void this.flush(session).catch(() => {
                  session.conn.close();
                  this.emit(
                    "error",
                    "同步内容未通过校验或无法保存，本地原数据已保留。",
                  );
                }),
              80,
            );
        }
        return;
      }
      throw Error("未知同步消息");
    }
    throw Error("未知设备消息");
  }
  private requestFocus(session: Session): Promise<void> {
    return this.store.receiveFocus ? this.send(session, { type: "request", keys: [focusSyncRequest] }) : Promise.resolve();
  }
  private async requestChats(session: Session) {
    if (!this.store.chatCursor || !this.store.receiveChats) return;
    const cursor = await this.store.chatCursor(session.conn.peer);
    await this.send(session, { type: "request", keys: [chatSyncRequest + cursor] });
  }
  private async sendChats(session: Session) {
    if (session.chatAfter === undefined || session.sendingChats || !this.store.chatTurns) return;
    const after = session.chatAfter;
    const pending = this.store.chatTurns(after);
    if (!pending.length) return;
    const turns: MobileConversationTurn[] = [];
    let size = 0;
    for (const turn of pending) {
      size += new TextEncoder().encode(JSON.stringify(turn)).length;
      if (turns.length && size > 180_000) break;
      turns.push(turn);
      if (turns.length === 6) break;
    }
    session.sendingChats = true;
    session.chatAfter = undefined;
    try { await this.send(session, { type: "conversation-turns", after, turns }); }
    finally { session.sendingChats = false; }
    if (session.chatAfter !== undefined) await this.sendChats(session);
  }
  private async sendFocus(session: Session) {
    const revision = session.focusRevision = (session.focusRevision ?? 0) + 1;
    const remainingMs = await this.store.focusLease!();
    if (session.focusRevision === revision && this.sessions.get(session.conn.peer) === session)
      await this.send(session, { type: "focus-dnd", remainingMs });
  }
  private async sendRecord(session: Session, record: ReplicaRecord) {
    const text = JSON.stringify(record),
      id = crypto.randomUUID(),
      total = Math.ceil(text.length / 12000);
    if (total > 100) throw Error("记录过大");
    for (let index = 0; index < total; index++)
      await this.send(session, {
        type: "chunk",
        id,
        index,
        total,
        text: text.slice(index * 12000, (index + 1) * 12000),
      });
  }
  private flush(session: Session): Promise<void> {
    clearTimeout(session.flushTimer);
    const records = session.pending.splice(0);
    if (!records.length) return session.applyChain;
    session.applyChain = session.applyChain.then(async () => {
      await this.store.receive(records);
      this.status.peers = this.status.peers.map((peer) =>
        peer.id === session.conn.peer
          ? { ...peer, lastSync: new Date().toISOString() }
          : peer,
      );
      if (this.sessions.get(session.conn.peer) === session)
        this.emit("ready", "同步完成");
    });
    return session.applyChain;
  }
  private async sendManifest(session: Session) {
    if (!session.authenticated || !session.conn.open) return;
    const records = await this.store.records(),
      id = crypto.randomUUID(),
      total = Math.max(1, Math.ceil(records.length / 100));
    for (let index = 0; index < total; index++)
      await this.send(session, {
        type: "manifest",
        id,
        index,
        total,
        entries: records
          .slice(index * 100, (index + 1) * 100)
          .map((record) => ({ key: recordKey(record), clock: record.clock })),
      });
  }
  private async transport(session: Session) {
    try {
      if (session.conn.transportLabel) {
        this.status.peers = this.status.peers.map((peer) =>
          peer.id === session.conn.peer
            ? {
                ...peer,
                transport: session.conn.transportLabel,
                lastSync: new Date().toISOString(),
              }
            : peer,
        );
        this.emit("ready", "同步完成");
        return;
      }
      const stats = await session.conn.peerConnection!.getStats();
      let relay = false;
      stats.forEach((report) => {
        if (
          report.type === "candidate-pair" &&
          report.state === "succeeded" &&
          report.nominated
        ) {
          const local = stats.get(report.localCandidateId),
            remote = stats.get(report.remoteCandidateId);
          relay =
            local?.candidateType === "relay" ||
            remote?.candidateType === "relay";
        }
      });
      this.status.peers = this.status.peers.map((peer) =>
        peer.id === session.conn.peer
          ? {
              ...peer,
              transport: relay ? "中继" : "直连",
              lastSync: new Date().toISOString(),
            }
          : peer,
      );
      this.emit("ready", "同步完成");
    } catch {}
  }
  private send(session: Session, value: unknown): Promise<void> {
    const job = session.sendChain.then(async () => {
      if (this.stopped || !this.settings || !session.conn.open) return;
      const sequence = ++session.out,
        packet = await encryptPeer(
          session.secret,
          value,
          `${session.challenge}|${this.settings.deviceId}|${session.conn.peer}|${sequence}`,
        );
      for (
        let i = 0;
        (session.conn.dataChannel?.bufferedAmount ?? 0) > 1_000_000;
        i++
      ) {
        if (i > 200) throw Error("发送超时");
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await session.conn.send({ type: "encrypted", sequence, packet });
    });
    session.sendChain = job.catch(() => undefined);
    return job;
  }
  async sync() {
    if (this.stopped) return;
    if (this.settings?.enabled && (!this.peer || this.peer.destroyed)) {
      this.stop();
      await this.start();
      return;
    }
    if (this.peer?.disconnected)
      try {
        this.peer.reconnect();
      } catch {}
    for (const session of this.sessions.values()) if (session.authenticated) {
      await this.requestFocus(session);
      await this.requestChats(session);
      await this.sendManifest(session);
    }
    this.connectKnown();
  }
  stop() {
    this.stopped = true;
    this.generation++;
    this.stopChanges?.();
    this.stopFocusChanges?.();
    clearInterval(this.focusRenewal);
    clearTimeout(this.retry);
    clearTimeout(this.manifestTimer);
    for (const session of this.sessions.values()) this.retire(session, false);
    this.sessions.clear();
    this.peer?.destroy();
    this.peer = null;
    this.emit("off", "同步已暂停");
  }
}
