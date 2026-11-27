import assert from "node:assert/strict";
import test from "node:test";
import { createDefaultLayout } from "../src/renderer/plugins/island/default-layout.ts";
import { islandAppearance } from "../src/shared/island-appearance.ts";
import { migrateLayoutDocument, rectsOverlap, canvasSettingsSchema } from "../src/shared/layout.ts";

test("slim island widgets remain within the canvas with no overlaps", () => {
  const surface = migrateLayoutDocument(createDefaultLayout()).compact;
  assert.equal(surface.canvas.height, 38);
  assert.ok(surface.items.some(item => item.widgetId === "hardware.monitor"));
  for (const [index, item] of surface.items.entries()) {
    assert.ok(item.rect.x >= 0 && item.rect.y >= 0 && item.rect.x + item.rect.w <= surface.canvas.width && item.rect.y + item.rect.h <= surface.canvas.height);
    assert.ok(surface.items.slice(index + 1).every(other => !rectsOverlap(item.rect, other.rect)));
  }
});
test("legacy canvas stays valid while transparent and opaque colored backgrounds round trip", () => {
  const layout = createDefaultLayout();
  delete layout.compact.canvas.backgroundMode;
  delete layout.compact.canvas.backgroundColor;
  const migrated = migrateLayoutDocument(layout);
  assert.equal(islandAppearance(migrated.compact.canvas).mode, "glass");
  for (const backgroundMode of ["transparent", "solid", "glass"] as const) {
    layout.compact.canvas = { ...layout.compact.canvas, backgroundMode, backgroundColor: "#123456", opacity: backgroundMode === "transparent" ? 0 : 1 };
    assert.deepEqual(migrateLayoutDocument(layout).expanded, layout.expanded);
    assert.equal(migrateLayoutDocument(layout).compact.canvas.backgroundMode, backgroundMode);
  }
  assert.equal(canvasSettingsSchema.safeParse({ ...layout.compact.canvas, backgroundColor: "url(x)" }).success, false);
});
test("dark backgrounds receive readable text and allow explicit text color", () => {
  const canvas = { ...createDefaultLayout().compact.canvas, backgroundMode: "solid" as const, backgroundColor: "#101010", opacity: 1 };
  assert.equal(islandAppearance(canvas).ink, "#f5f5f5");
  assert.equal(islandAppearance(canvas).rgb, "16, 16, 16");
  assert.equal(islandAppearance({ ...canvas, textColor: "#aabbcc" }).ink, "#aabbcc");
  assert.equal(islandAppearance({ ...canvas, backgroundColor: "#fafafa" }).ink, "#242424");
});
