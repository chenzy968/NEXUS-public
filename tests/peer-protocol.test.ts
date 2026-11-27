import test from "node:test";
import assert from "node:assert/strict";
import { PeerSync, type PeerSyncStore } from "../src/shared/peer-sync.ts";
import {
  decryptPeer,
  encryptPeer,
  localReplica,
  peerSettingsSchema,
  randomSecret,
  recordKey,
  type ReplicaRecord,
} from "../src/shared/replica.ts";
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222",
  nid = "33333333-3333-4333-8333-333333333333";
function endpoint(
  deviceId: string,
  peerId: string,
  records: ReplicaRecord[],
  secret: string,
) {
  const packets: unknown[] = [],
    received: unknown[][] = [],
    settings = peerSettingsSchema.parse({
      deviceId,
      deviceName: "测试",
      enabled: true,
    });
  const store: PeerSyncStore = {
      settings: async () => settings,
      invites: async () => [],
      trust: async () => undefined,
      records: async () => records,
      receive: async (values) => {
        received.push(values);
      },
      onChange: () => () => undefined,
    },
    engine = new PeerSync(store, () => undefined) as any;
  engine.settings = settings;
  const session: any = {
    conn: {
      peer: peerId,
      open: true,
      send: (packet: unknown) => packets.push(packet),
      dataChannel: { bufferedAmount: 0 },
      close: () => undefined,
    },
    challenge: "test-challenge",
    secret,
    authenticated: true,
    initiator: false,
    out: 0,
    incoming: 0,
    sendChain: Promise.resolve(),
    receiveChain: Promise.resolve(),
    applyChain: Promise.resolve(),
    pending: [],
    chunks: new Map(),
  };
  engine.sessions.set(peerId, session);
  return { engine, session, packets, received, settings };
}
async function incoming(
  target: ReturnType<typeof endpoint>,
  sender: string,
  sequence: number,
  value: unknown,
) {
  const packet = await encryptPeer(
    target.session.secret,
    value,
    `test-challenge|${sender}|${target.settings.deviceId}|${sequence}`,
  );
  await target.engine.process(target.session, {
    type: "encrypted",
    sequence,
    packet,
  });
}
async function decoded(target: ReturnType<typeof endpoint>, index: number) {
  const envelope = target.packets[index] as any;
  return decryptPeer(
    target.session.secret,
    envelope.packet,
    `test-challenge|${target.settings.deviceId}|${target.session.conn.peer}|${envelope.sequence}`,
  ) as Promise<any>;
}
test("a manifest explicitly requests an absent remote record, then applies encrypted chunks; it never depends on another local edit", async () => {
  const secret = randomSecret(),
    record = localReplica(
      undefined,
      "note",
      nid,
      {
        id: nid,
        title: "手机新增",
        content: "电脑没有这个记录",
        updatedAt: new Date().toISOString(),
      },
      a,
    ),
    left = endpoint(a, b, [record], secret),
    right = endpoint(b, a, [], secret),
    manifestId = crypto.randomUUID();
  await incoming(right, a, 1, {
    type: "manifest",
    id: manifestId,
    index: 0,
    total: 2,
    entries: [{ key: recordKey(record), clock: record.clock }],
  });
  assert.equal(right.packets.length, 0);
  await incoming(right, a, 2, {
    type: "manifest",
    id: manifestId,
    index: 1,
    total: 2,
    entries: [],
  });
  const request = await decoded(right, 0);
  assert.deepEqual(request, { type: "request", keys: [recordKey(record)] });
  await incoming(left, b, 1, request);
  const chunk = await decoded(left, 0);
  assert.equal(chunk.type, "chunk");
  await incoming(right, a, 3, chunk);
  await right.engine.flush(right.session);
  assert.deepEqual(right.received, [[record]]);
  await assert.rejects(() => incoming(right, a, 3, chunk));
  left.engine.stop();
  right.engine.stop();
});
test("unknown record requests cannot retrieve settings, secrets or filesystem paths", async () => {
  const endpointA = endpoint(a, b, [], randomSecret());
  await incoming(endpointA, b, 1, {
    type: "request",
    keys: ["settings:ai-key", "D:/private.md", "note:missing"],
  });
  assert.equal(endpointA.packets.length, 0);
  await assert.rejects(() =>
    incoming(endpointA, b, 2, {
      type: "request",
      keys: [],
      path: "D:/private.md",
    }),
  );
  endpointA.engine.stop();
});
