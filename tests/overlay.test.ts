import assert from "node:assert/strict";
import test from "node:test";
import { assistantPanelSize, assistantPositionAt, assistantTabSize, migrateOverlaySettings, overlayFrame, overlayPatchSchema, overlayPresentationSchema, overlaySettingsSchema, type OverlayDisplay, type OverlayFrame } from "../src/shared/overlay.ts";

const display: OverlayDisplay = {
  id: 1, label: "主屏", primary: true,
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1032 },
};
const presentation = overlayPresentationSchema.parse({
  view: "compact", compact: { width: 560, height: 38 }, expanded: { width: 720, height: 380 },
});
const at = (frame: OverlayFrame) => [frame.bounds.x + frame.bar.x, frame.bounds.y + frame.bar.y];

function contained(frame: OverlayFrame, screen: OverlayDisplay) {
  assert.ok(frame.bounds.x >= screen.bounds.x && frame.bounds.y >= screen.bounds.y);
  assert.ok(frame.bounds.x + frame.bounds.width <= screen.bounds.x + screen.bounds.width);
  assert.ok(frame.bounds.y + frame.bounds.height <= screen.bounds.y + screen.bounds.height);
  for (const rect of frame.popup ? [frame.bar, frame.popup] : [frame.bar]) {
    assert.ok(rect.x >= 0 && rect.y >= 0);
    assert.ok(rect.x + rect.width <= frame.bounds.width && rect.y + rect.height <= frame.bounds.height);
  }
}

test("retired desktop strip profiles load as the top capsule and cannot be reselected", () => {
  assert.deepEqual(migrateOverlaySettings({ version: 1, mode: "taskbar", displayId: 7, width: 380 }), {
    version: 1, mode: "island", displayId: 7, assistantTheme: "black", assistantPosition: 0.5,
  });
  assert.equal(migrateOverlaySettings({ mode: "assistant", assistantTheme: "black" }).assistantTheme, "black");
  assert.equal(migrateOverlaySettings({ mode: "assistant", assistantTheme: "white", assistantPosition: 0.8 }).assistantPosition, 0.8);
  assert.equal(migrateOverlaySettings({ mode: "assistant", assistantTheme: "white" }).assistantTheme, "white");
  assert.equal(overlayPatchSchema.safeParse({ assistantPosition: 1.5 }).success, false);
  assert.equal(overlayPatchSchema.safeParse({ assistantTheme: "black" }).success, true);
  assert.equal(overlayPatchSchema.safeParse({ assistantTheme: "black-circle" }).success, true);
  assert.equal(migrateOverlaySettings({ mode: "assistant", assistantTheme: "black-circle" }).assistantTheme, "black-circle");
  assert.equal(overlayPatchSchema.safeParse({ assistantTheme: "pink" }).success, false);
  assert.equal(overlayPatchSchema.safeParse({ mode: "taskbar" }).success, false);
  assert.equal(overlayPresentationSchema.safeParse({ ...presentation, target: "taskbar" }).success, false);
  assert.equal(overlayPatchSchema.safeParse({ mode: "assistant", command: "extra" }).success, false);
});

test("the top capsule stays centered as its configurable surfaces expand", () => {
  const settings = overlaySettingsSchema.parse({});
  for (const view of ["compact", "expanded"] as const) {
    const frame = overlayFrame(settings, [display], { ...presentation, view });
    assert.equal(frame.mode, "island");
    assert.equal(at(frame)[0] + frame.bar.width / 2, 960);
    assert.equal(at(frame)[1], 28);
    assert.equal(frame.popup, null);
    contained(frame, display);
  }
});

test("the status island opens its panel without moving or resizing its native window", () => {
  const settings = overlaySettingsSchema.parse({ mode: "assistant" });
  const compact = overlayFrame(settings, [display], presentation);
  const expanded = overlayFrame(settings, [display], { ...presentation, view: "expanded" });
  assert.deepEqual(compact.bounds, expanded.bounds);
  assert.deepEqual(compact.bar, expanded.bar);
  assert.deepEqual(compact.popup, expanded.popup);
  assert.equal(at(compact)[1], display.workArea.y);
  assert.equal(compact.bar.width, assistantTabSize.width);
  assert.equal(compact.bar.height, assistantTabSize.height);
  assert.equal(expanded.popup?.width, assistantPanelSize.width);
  assert.equal(expanded.popup?.y, expanded.bar.y + expanded.bar.height + 8);
  contained(compact, display);
  contained(expanded, display);
});

test("status panels fit on a small secondary display", () => {
  const bounds = { x: -290, y: -210, width: 290, height: 235 };
  const small = { ...display, id: 2, primary: false, bounds, workArea: bounds };
  const settings = overlaySettingsSchema.parse({ mode: "assistant", displayId: small.id });
  for (const view of ["compact", "expanded"] as const) {
    const frame = overlayFrame(settings, [display, small], { ...presentation, view });
    assert.ok(frame.popup);
    contained(frame, small);
  }
});

test("a dragged status island sticks to the screen top and keeps its panels within the display", () => {
  const bounds = { x: -1280, y: -240, width: 1280, height: 800 };
  const workArea = { ...bounds, y: bounds.y + 48, height: bounds.height - 48 };
  const secondary = { ...display, id: 2, primary: false, bounds, workArea };
  const settings = overlaySettingsSchema.parse({ mode: "assistant", displayId: secondary.id });
  for (const x of [-2000, -890, 100]) {
    const assistantPosition = assistantPositionAt(workArea, assistantTabSize.width, x);
    const saved = { ...settings, assistantPosition };
    const compact = overlayFrame(saved, [display, secondary], presentation);
    assert.deepEqual(at(compact), [Math.max(bounds.x + 8, Math.min(-assistantTabSize.width - 8, x)), bounds.y]);
    for (const view of ["compact", "expanded"] as const) {
      const frame = overlayFrame(saved, [display, secondary], { ...presentation, view });
      assert.deepEqual(at(frame), at(compact));
      assert.deepEqual(frame.bounds, compact.bounds);
      assert.ok(frame.popup);
      assert.ok(frame.bounds.x + frame.popup.x >= bounds.x);
      assert.ok(frame.bounds.x + frame.popup.x + frame.popup.width <= bounds.x + bounds.width);
      contained(frame, secondary);
    }
  }
});
