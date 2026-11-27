import test from "node:test";
import assert from "node:assert/strict";
import {
  canonical,
  changesForManifest,
  compareClocks,
  decodeInvite,
  decryptPeer,
  encodeInvite,
  encryptPeer,
  expireReplicaEvents,
  localReplica,
  mergeReplicas,
  randomSecret,
  resolveReplicaConflict,
  validateReplica,
  type ReplicaState,
} from "../src/shared/replica.ts";
import {
  mobilePlanSchema,
  validateMobileImage,
} from "../src/shared/mobile-assistant.ts";
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222",
  id = "33333333-3333-4333-8333-333333333333";
const note = {
    id,
    title: "周报",
    content: "自己的记录",
    updatedAt: "2026-11-18T00:00:00.000Z",
  },
  empty = (): ReplicaState => ({ records: [], conflicts: [] });
test("causal updates sync once, including a phone edit after receiving a desktop record", () => {
  const first = localReplica(undefined, "note", id, note, a),
    phone = localReplica(
      first,
      "note",
      id,
      { ...note, content: "外出时的修改" },
      b,
    ),
    merged = mergeReplicas({ records: [first], conflicts: [] }, [phone]);
  assert.equal(merged.changed.length, 1);
  assert.equal(compareClocks(phone.clock, first.clock), "newer");
  assert.equal(
    changesForManifest(merged.state.records, [
      { key: "note:" + id, clock: phone.clock },
    ]).length,
    0,
  );
  assert.deepEqual(mergeReplicas(merged.state, [first]).state, merged.state);
});
test("offline edits create a durable conflict and explicit resolution dominates both histories", () => {
  const first = localReplica(undefined, "note", id, note, a),
    left = localReplica(first, "note", id, { ...note, content: "电脑版本" }, a),
    right = localReplica(
      first,
      "note",
      id,
      { ...note, content: "手机版本" },
      b,
    );
  const merged = mergeReplicas({ records: [left], conflicts: [] }, [right]);
  assert.equal(merged.changed.length, 0);
  assert.equal(merged.state.conflicts.length, 1);
  assert.equal(mergeReplicas(merged.state, [right]).state.conflicts.length, 1);
  const resolved = resolveReplicaConflict(
    merged.state,
    "note:" + id,
    "remote",
    a,
  );
  assert.equal(compareClocks(resolved.record.clock, left.clock), "newer");
  assert.equal(compareClocks(resolved.record.clock, right.clock), "newer");
  assert.equal((resolved.record.data as typeof note).content, "手机版本");
  assert.equal(resolved.state.conflicts.length, 0);
});
test("concurrent matching content joins clocks without asking the user; equal clocks cannot conceal differing content", () => {
  const left = localReplica(undefined, "note", id, note, a),
    right = localReplica(undefined, "note", id, note, b),
    merged = mergeReplicas({ records: [left], conflicts: [] }, [right]);
  assert.equal(merged.state.conflicts.length, 0);
  assert.equal(
    compareClocks(merged.state.records[0].clock, left.clock),
    "newer",
  );
  assert.throws(() =>
    mergeReplicas({ records: [left], conflicts: [] }, [
      { ...left, data: { ...note, content: "篡改" } },
    ]),
  );
});
test("expiry propagates as a tombstone and an offline older copy cannot resurrect it; courses persist", () => {
  const event = {
      id,
      title: "取快递",
      startAt: "2026-11-18T00:00:00.000Z",
      endAt: "2026-11-18T00:30:00.000Z",
      location: "",
      notes: "",
      tentative: false,
      autoDelete: true,
    },
    first = localReplica(undefined, "event", id, event, a),
    result = expireReplicaEvents(
      { records: [first], conflicts: [] },
      b,
      Date.parse("2026-11-18T00:31:00Z"),
    );
  assert.equal(result.changed[0].deleted, true);
  assert.equal(
    mergeReplicas(result.state, [first]).state.records[0].deleted,
    true,
  );
  assert.throws(() =>
    validateReplica({
      ...first,
      data: { ...event, timetableCourseId: "course" },
    }),
  );
  assert.equal(
    expireReplicaEvents(
      {
        records: [
          localReplica(
            undefined,
            "event",
            id,
            { ...event, autoDelete: false, timetableCourseId: "course" },
            a,
          ),
        ],
        conflicts: [],
      },
      a,
      Date.now(),
    ).changed.length,
    0,
  );
});
test("incoming records reject arbitrary file paths, mismatched IDs, invalid time and unknown capabilities", () => {
  const record = localReplica(undefined, "note", id, note, a);
  assert.throws(() =>
    validateReplica({
      ...record,
      data: { ...note, path: "D:/用户原仓库/周报.md" },
    }),
  );
  assert.throws(() => validateReplica({ ...record, data: { ...note, id: a } }));
  assert.throws(() => validateReplica({ ...record, kind: "settings" }));
  assert.throws(() => validateReplica({ ...record, deleted: true }));
  assert.throws(() =>
    localReplica(
      undefined,
      "event",
      id,
      {
        id,
        title: "时间错误",
        startAt: "2026-11-18T01:00:00Z",
        endAt: "2026-11-18T00:00:00Z",
      },
      a,
    ),
  );
  assert.equal(canonical({ b: 2, a: 1 }), canonical({ a: 1, b: 2 }));
});
test("pair invitations expire and encrypted payloads are bound to peer identity, sequence and secret", async () => {
  const secret = randomSecret(),
    invite = {
      deviceId: a,
      deviceName: "测试电脑",
      secret,
      expiresAt: Date.now() + 600000,
    },
    code = encodeInvite(invite);
  assert.deepEqual(decodeInvite(code), invite);
  assert.throws(() => decodeInvite(code, invite.expiresAt + 1));
  assert.throws(() => decodeInvite(code, invite.expiresAt - 3600000));
  const aad = "challenge|" + a + "|" + b + "|1",
    packet = await encryptPeer(secret, note, aad);
  assert.deepEqual(await decryptPeer(secret, packet, aad), note);
  await assert.rejects(() => decryptPeer(randomSecret(), packet, aad));
  await assert.rejects(() => decryptPeer(secret, packet, aad + "2"));
  await assert.rejects(() =>
    decryptPeer(
      secret,
      { ...packet, data: packet.data.slice(0, -2) + "xx" },
      aad,
    ),
  );
});
test("image proposals validate signatures, separate memories and reject API or filesystem mutations", () => {
  const image = {
    id,
    name: "通知.png",
    dataUrl:
      "data:image/png;base64," +
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]).toString(
        "base64",
      ),
  };
  assert.equal(validateMobileImage(image).id, id);
  assert.throws(() =>
    validateMobileImage({ ...image, dataUrl: "https://example.com/image.png" }),
  );
  assert.throws(() =>
    validateMobileImage({
      ...image,
      dataUrl: image.dataUrl.replace("png", "jpeg"),
    }),
  );
  assert.equal(
    mobilePlanSchema.safeParse({
      reply: "请确认",
      actions: [],
      memories: [
        { title: "偏好", content: "偏好提前安排", evidence: "用户原话" },
      ],
    }).success,
    true,
  );
  for (const action of [
    { type: "settings.write", apiKey: "x" },
    { type: "note.create", title: "a", content: "b", path: "D:/a" },
    { type: "shell", command: "anything" },
  ])
    assert.equal(
      mobilePlanSchema.safeParse({
        reply: "x",
        actions: [action],
        memories: [],
      }).success,
      false,
    );
});
