import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ConversationStore, recallWeight } from "../src/main/services/conversation-store.ts";

test("conversation archive persists a mobile cursor and rolls back an incomplete batch", async t => {
  const folder = await mkdtemp(join(tmpdir(), "nexus-conversation-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = join(folder, "chat.sqlite");
  const store = new ConversationStore(file);
  const peer = crypto.randomUUID();
  const turn = { id: crypto.randomUUID(), conversationId: crypto.randomUUID(), at: new Date().toISOString(),
    user: "本文来自我的手机", assistant: "明白。", sequence: 1 };
  await assert.rejects(store.importMobile(peer, 0, [turn, { ...turn, sequence: 3 }]), /序号不连续/);
  assert.equal(await store.cursor(peer), 0);
  assert.deepEqual(await store.list(), []);
  await store.importMobile(peer, 0, [turn]);
  await store.importMobile(peer, 0, [turn]);
  const reopened = new ConversationStore(file);
  assert.equal(await reopened.cursor(peer), 1);
  const [conversation] = await reopened.list();
  assert.equal(conversation.source, "android");
  assert.equal((await reopened.history(conversation.id)).turns.length, 1);
  assert.equal((await reopened.pending())[0].user, turn.user);
});

test("staged forgetting keeps exact old clues useful and suppresses immediate repeats", () => {
  const day = 86_400_000, now = Date.UTC(2026, 10, 26);
  assert.deepEqual([2, 10, 45, 100].map(days => recallWeight(now - days * day, 0, now, false)), [1, .78, .52, .28]);
  assert.equal(recallWeight(now - 100 * day, 0, now, true), .48);
  assert.equal(recallWeight(now - day, now - 1000, now, false), .45);
});

test("two independent search clues recall an old turn through the local graph", async t => {
  const folder = await mkdtemp(join(tmpdir(), "nexus-conversation-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const store = new ConversationStore(join(folder, "chat.sqlite"));
  const at = "2026-11-24T03:00:00.000Z";
  const turn = (user: string) => ({ id: crypto.randomUUID(), conversationId: crypto.randomUUID(), at, user, assistant: "好。" });
  const old = turn("去图书馆二楼带转接线");
  const club = turn("limboo");
  const report = turn("quarterly");
  await store.save([old], "desktop", true);
  await store.save([club], "desktop", true, [{ id: old.id, reinforce: true }]);
  await store.save([report], "desktop", true, [{ id: old.id, reinforce: true }]);
  const now = Date.parse(at) + 3_600_000;
  assert.equal((await store.recall("limboo", "limboo", undefined, now)).some(turn => turn.id === old.id), false);
  const combined = await store.recall("limboo quarterly", "limboo quarterly", undefined, now);
  assert.equal(combined.some(turn => turn.id === old.id), true);
});
