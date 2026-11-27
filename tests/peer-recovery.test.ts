import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { PeerSync, type PeerSyncStore } from "../src/shared/peer-sync.ts";
import { peerSettingsSchema, randomSecret } from "../src/shared/replica.ts";
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222";
class PendingConnection extends EventEmitter {
  peer = b;
  open = false;
  closed = 0;
  send() {}
  close() {
    this.closed++; /* Real PeerJS does not emit close until it has opened. */
  }
}
function setup() {
  const settings = peerSettingsSchema.parse({
    deviceId: a,
    deviceName: "测试",
    enabled: true,
    peers: [
      {
        id: b,
        name: "对方",
        secret: randomSecret(),
        pairedAt: new Date().toISOString(),
      },
    ],
  });
  const store: PeerSyncStore = {
    settings: async () => settings,
    invites: async () => [],
    trust: async () => {},
    records: async () => [],
    receive: async () => {},
    onChange: () => () => {},
  };
  const statuses: any[] = [],
    engine = new PeerSync(store, (status) => statuses.push(status)) as any,
    next: PendingConnection[] = [];
  engine.settings = settings;
  engine.peer = {
    open: true,
    destroyed: false,
    disconnected: false,
    connect: () => {
      const conn = new PendingConnection();
      next.push(conn);
      return conn;
    },
    destroy: () => {},
  };
  return { engine, statuses, next };
}
test("a never-opened PeerJS connection is removed at timeout and a new attempt can start", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine, next, statuses } = setup(),
    first = new PendingConnection();
  engine.bind(first, true);
  assert.equal(engine.sessions.size, 1);
  t.mock.timers.tick(30000);
  assert.equal(first.closed, 1);
  assert.equal(engine.sessions.size, 0);
  assert.equal(statuses.at(-1).state, "error");
  t.mock.timers.tick(15000);
  assert.equal(next.length, 1);
  assert.equal(engine.sessions.size, 1);
  engine.stop();
});
test("broker EXPIRE frees the exact failed attempt without dropping unrelated peers", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine, next } = setup(),
    first = new PendingConnection();
  engine.bind(first, true);
  engine.handlePeerError({
    type: "peer-unavailable",
    message: "Could not connect to peer " + b,
  });
  assert.equal(engine.sessions.size, 0);
  t.mock.timers.tick(15000);
  assert.equal(next.length, 1);
  first.emit("close");
  assert.equal(
    engine.sessions.size,
    1,
    "late close from the old attempt must not remove its replacement",
  );
  engine.stop();
});
test("negotiation errors clean pending entries even when the library emits no close", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine } = setup(),
    conn = new PendingConnection();
  engine.bind(conn, true);
  conn.emit("error", new Error("negotiation failed"));
  assert.equal(engine.sessions.size, 0);
  assert.equal(conn.closed, 1);
  engine.stop();
});
test("temporary network interruption has a grace period, sustained interruption reconnects", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { engine } = setup(),
    conn = new PendingConnection();
  engine.bind(conn, true);
  const session = engine.sessions.get(b);
  session.authenticated = true;
  conn.emit("iceStateChanged", "disconnected");
  t.mock.timers.tick(8000);
  conn.emit("iceStateChanged", "connected");
  t.mock.timers.tick(5000);
  assert.equal(engine.sessions.size, 1);
  conn.emit("iceStateChanged", "disconnected");
  t.mock.timers.tick(12000);
  assert.equal(engine.sessions.size, 0);
  engine.stop();
});
