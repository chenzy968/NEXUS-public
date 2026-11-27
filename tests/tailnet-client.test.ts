import test from "node:test";
import assert from "node:assert/strict";
import {
  createTailnetClient,
  type NativeTailnet,
} from "../src/shared/tailnet-client.ts";
import { peerSettingsSchema } from "../src/shared/replica.ts";
test("mobile reload closes native sockets from the previous generation before reconnecting", async () => {
  const settings = peerSettingsSchema.parse({
      deviceId: crypto.randomUUID(),
      deviceName: "手机",
      transport: "tailscale",
    }),
    remote = crypto.randomUUID();
  const alive = new Set<string>(["stale-native-socket"]);
  const listeners = new Set<(value: any) => void>();
  let resets = 0;
  const frames: string[] = [];
  const native: NativeTailnet = {
    reset: async () => {
      resets++;
      for (const id of [...alive]) {
        alive.delete(id);
        for (const callback of listeners) callback({ id, state: "closed" });
      }
    },
    connect: async ({ id }) => {
      alive.add(id);
    },
    send: async ({ id, line }) => {
      assert.ok(alive.has(id));
      frames.push(line);
    },
    close: async ({ id }) => {
      alive.delete(id);
    },
    addListener: async (_event, callback) => {
      listeners.add(callback);
      return {
        remove: async () => {
          listeners.delete(callback);
        },
      };
    },
  };
  const first = await createTailnetClient(settings, native);
  assert.equal(alive.size, 0);
  const old = first.connect(remote, {
    endpoint: { host: "100.80.0.1", port: 42831 },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(alive.size, 1);
  // A page reload loses its JS instance without calling destroy().
  const second = await createTailnetClient(settings, native);
  assert.equal(resets, 2);
  assert.equal(alive.size, 0);
  assert.equal(old.open, false);
  const fresh = second.connect(remote, {
    endpoint: { host: "100.80.0.1", port: 42831 },
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const id = [...alive][0];
  for (const callback of listeners)
    callback({
      id,
      state: "data",
      line: JSON.stringify({ link: 1, deviceId: remote }),
    });
  assert.equal(fresh.open, true);
  await fresh.send({ type: "encrypted", packet: "test" });
  assert.ok(
    frames.some((line) => JSON.parse(line).payload?.type === "encrypted"),
  );
  first.destroy();
  second.destroy();
  assert.equal(alive.size, 0);
});
