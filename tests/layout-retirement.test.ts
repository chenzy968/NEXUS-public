import assert from "node:assert/strict";
import test from "node:test";
import { migrateLayoutDocument } from "../src/shared/layout.ts";
import { createDefaultLayout } from "../src/renderer/plugins/island/default-layout.ts";

test("removes retired built-in widgets from both surfaces without moving other widgets", () => {
  const layout = createDefaultLayout();
  for (const surface of [layout.compact, layout.expanded]) {
    surface.items.push({ ...structuredClone(surface.items[0]), instanceId: "retired-assistant", widgetId: "logic-assistant.companion" });
    surface.items.push({ ...structuredClone(surface.items[0]), instanceId: "retired-qq", widgetId: "qq-tasks.inbox" });
  }
  const expected = createDefaultLayout();
  const migrated = migrateLayoutDocument(layout);
  assert.deepEqual(migrated, migrateLayoutDocument(expected));
  assert.ok(layout.compact.items.some(item => item.instanceId === "retired-assistant"));
});
test("keeps unrecognized Forge widgets when retiring a built-in module", () => {
  const layout = createDefaultLayout();
  layout.compact.canvas.allowOverlap = true;
  const external = { ...structuredClone(layout.compact.items[0]), instanceId: "external-widget", widgetId: "custom-api.status" };
  layout.compact.items.push(external);
  const migrated = migrateLayoutDocument(layout);
  assert.deepEqual(migrated.compact.items.find(item => item.instanceId === external.instanceId), external);
});
