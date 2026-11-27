import test from "node:test";
import assert from "node:assert/strict";
import { createServer, createConnection, type Socket } from "node:net";
import { once } from "node:events";
import { socketLink } from "../src/main/services/tailnet-transport.ts";
import {
  JsonLink,
  LinkEvents,
  isTailnetHost,
  tailnetEndpointSchema,
  type SyncPeer,
  type TailnetEndpoint,
} from "../src/shared/sync-link.ts";
import {
  PeerSync,
  type PeerSyncStore,
  type PeerSyncStatus,
} from "../src/shared/peer-sync.ts";
import {
  peerSettingsSchema,
  randomSecret,
  localReplica,
  mergeReplicas,
  encodeInvite,
  decodeInvite,
  type PeerSettings,
  type PeerInvite,
  type ReplicaState,
  type ReplicaRecord,
} from "../src/shared/replica.ts";
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222";
async function until(check: () => boolean, timeout = 5000) {
  const end = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > end) throw Error("同步未完成");
    await new Promise((r) => setTimeout(r, 15));
  }
}
function memory(id: string) {
  let settings = peerSettingsSchema.parse({
    deviceId: id,
    deviceName: id === a ? "电脑" : "手机",
    enabled: true,
    transport: "tailscale",
    tailnet: { host: "100.90.1.1" },
  });
  let state: ReplicaState = { records: [], conflicts: [] };
  const changes = new Set<() => void>();
  const invites: PeerInvite[] = [];
  const store: PeerSyncStore = {
    settings: async () => settings,
    invites: async () => invites,
    trust: async (peer) => {
      settings = {
        ...settings,
        peers: [...settings.peers.filter((p) => p.id !== peer.id), peer],
      };
    },
    records: async () => state.records,
    receive: async (records) => {
      state = mergeReplicas(state, records).state;
    },
    onChange: (callback) => {
      changes.add(callback);
      return () => {
        changes.delete(callback);
      };
    },
  };
  return {
    store,
    invites,
    settings: () => settings,
    state: () => state,
    edit(record: ReplicaRecord) {
      state = mergeReplicas(state, [record]).state;
      for (const callback of changes) callback();
    },
  };
}
test("Tailscale endpoints reject ordinary LAN, loopback, DNS names, credentials and unsafe ports", () => {
  for (const ip of ["100.64.0.1", "100.127.255.254"])
    assert.equal(isTailnetHost(ip), true);
  for (const ip of [
    "127.0.0.1",
    "192.168.1.2",
    "100.63.1.2",
    "100.128.0.1",
    "100.064.1.1",
    "100.64.256.1",
    "100.64.0.1.evil",
    "example.com",
  ])
    assert.equal(isTailnetHost(ip), false);
  assert.throws(() =>
    tailnetEndpointSchema.parse({ host: "100.80.1.1", port: 80 }),
  );
  assert.throws(() =>
    tailnetEndpointSchema.parse({
      host: "100.80.1.1",
      port: 42831,
      path: "/private",
    }),
  );
  const invite = {
    deviceId: a,
    deviceName: "电脑",
    secret: randomSecret(),
    expiresAt: Date.now() + 600000,
    endpoint: { host: "100.80.1.1", port: 42831 },
  };
  assert.deepEqual(decodeInvite(encodeInvite(invite)), invite);
});
test("framed transport rejects identity substitution and oversized frames", () => {
  const link = new JsonLink(
    a,
    b,
    () => {},
    () => {},
  );
  assert.throws(() =>
    link.accept(JSON.stringify({ link: 1, deviceId: crypto.randomUUID() })),
  );
  assert.throws(() => link.accept("x".repeat(512001)));
  assert.equal(link.open, false);
});
test("actual TCP sync authenticates, transfers large encrypted notes, updates and deletes, then reconnects", async (t) => {
  const left = memory(a),
    right = memory(b),
    sockets = new Set<Socket>();
  let focusRemaining = 0;
  let focusChanged = () => {};
  const receivedFocus: { peer: string; remainingMs: number }[] = [];
  const chat = Array.from({ length: 8 }, (_, index) => ({
    id: crypto.randomUUID(), conversationId: b, at: new Date().toISOString(),
    user: `手机轮次 ${index + 1}`, assistant: "这是一条回复。", sequence: index + 1,
  }));
  let cursor = 0;
  let batches = 0;
  left.store.chatCursor = async () => cursor;
  left.store.receiveChats = async (peer, after, turns) => {
    assert.equal(peer, b);
    assert.equal(after, cursor);
    assert.deepEqual(turns, chat.slice(after, after + turns.length));
    cursor += turns.length;
    batches++;
  };
  right.store.chatTurns = after => chat.slice(after, after + 6);
  left.store.focusLease = async () => focusRemaining;
  left.store.onFocusChange = callback => { focusChanged = callback; return () => { focusChanged = () => {}; }; };
  right.store.receiveFocus = (peer, remainingMs) => receivedFocus.push({ peer, remainingMs });
  const statuses: { left: PeerSyncStatus; right: PeerSyncStatus } = {
    left: { state: "off", message: "", peers: [] },
    right: { state: "off", message: "", peers: [] },
  };
  const serverPeer = Object.assign(new LinkEvents(), {
    open: true,
    destroyed: false,
    disconnected: false,
    connect() {
      throw Error("server only");
    },
    reconnect() {},
    destroy() {
      this.destroyed = true;
      for (const socket of sockets) socket.destroy();
    },
  }) as SyncPeer & LinkEvents;
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socketLink(
      socket,
      a,
      undefined,
      (link) =>
        serverPeer instanceof LinkEvents && serverPeer.emit("connection", link),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as { port: number }).port;
  const mobilePeer = Object.assign(new LinkEvents(), {
    open: true,
    destroyed: false,
    disconnected: false,
    connect(id: string, _options?: { endpoint?: TailnetEndpoint }) {
      const socket = createConnection({ host: "127.0.0.1", port });
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      return socketLink(socket, b, id);
    },
    reconnect() {},
    destroy() {
      this.destroyed = true;
      for (const socket of sockets) socket.destroy();
    },
  }) as SyncPeer & LinkEvents;
  const engineA = new PeerSync(
    left.store,
    (status) => {
      statuses.left = status;
    },
    async () => {
      setTimeout(() => {
        (serverPeer as LinkEvents).emit("open");
      }, 0);
      return serverPeer;
    },
  );
  const engineB = new PeerSync(
    right.store,
    (status) => {
      statuses.right = status;
    },
    async () => {
      setTimeout(() => {
        (mobilePeer as LinkEvents).emit("open");
      }, 0);
      return mobilePeer;
    },
  );
  t.after(async () => {
    engineB.stop();
    engineA.stop();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const invite: PeerInvite = {
    deviceId: a,
    deviceName: "电脑",
    secret: randomSecret(),
    expiresAt: Date.now() + 600000,
    endpoint: { host: "100.90.1.1", port: 42831 },
  };
  left.invites.push(invite);
  const nid = crypto.randomUUID();
  left.edit(
    localReplica(
      undefined,
      "note",
      nid,
      {
        id: nid,
        title: "大笔记",
        content: "测试正文".repeat(25000),
        updatedAt: new Date().toISOString(),
      },
      a,
    ),
  );
  await engineA.start();
  await engineB.start();
  await until(
    () => statuses.left.state === "ready" && statuses.right.state === "ready",
  );
  await engineB.pair({ ...invite, secret: randomSecret() });
  await until(() => statuses.left.state === "error" && sockets.size === 0);
  assert.equal(
    right.state().records.length,
    0,
    "wrong pairing key must not receive notes",
  );
  assert.equal(left.settings().peers.length, 0);
  assert.equal(receivedFocus.length, 0);
  assert.equal(cursor, 0);
  await engineB.pair(invite);
  await until(() => cursor === 8);
  assert.equal(batches, 2);
  await until(() => right.state().records.some((r) => r.id === nid));
  await until(() => receivedFocus.at(-1)?.remainingMs === 0);
  focusRemaining = 42_000;
  focusChanged();
  await until(() => receivedFocus.at(-1)?.remainingMs === 42_000);
  assert.equal(receivedFocus.at(-1)?.peer, a);
  focusRemaining = 0;
  focusChanged();
  await until(() => receivedFocus.at(-1)?.remainingMs === 0);
  assert.equal((right.state().records[0].data as any).content.length, 100000);
  assert.deepEqual(
    right.settings().peers[0].endpoint,
    invite.endpoint,
    "endpoint is retained for future reconnects",
  );
  const edited = localReplica(
    right.state().records[0],
    "note",
    nid,
    {
      ...(right.state().records[0].data as object),
      content: "手机修改",
      updatedAt: new Date().toISOString(),
    },
    b,
  );
  right.edit(edited);
  await engineB.sync();
  await until(
    () =>
      (left.state().records.find((r) => r.id === nid)?.data as any)?.content ===
      "手机修改",
  );
  const deleted = localReplica(
    left.state().records.find((r) => r.id === nid),
    "note",
    nid,
    null,
    a,
    true,
  );
  left.edit(deleted);
  await engineA.sync();
  await until(
    () => right.state().records.find((r) => r.id === nid)?.deleted === true,
  );
  focusRemaining = 32_000;
  focusChanged();
  await until(() => receivedFocus.at(-1)?.remainingMs === 32_000);
  for (const socket of sockets) socket.destroy();
  await until(() => !statuses.right.peers[0]?.connected);
  assert.equal(receivedFocus.at(-1)?.remainingMs, 0);
  chat.push({ ...chat[0], id: crypto.randomUUID(), sequence: 9, user: "离线完成的轮次" });
  await engineB.sync();
  await until(() => statuses.right.peers[0]?.connected === true);
  await until(() => cursor === 9);
  assert.equal(batches, 3);
  await until(() => receivedFocus.at(-1)?.remainingMs === 32_000);
  assert.equal(
    right.state().records.find((r) => r.id === nid)?.deleted,
    true,
    "reconnect must not resurrect deleted records",
  );
});
