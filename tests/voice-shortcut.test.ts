import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_VOICE_SHORTCUT, normalizeVoiceShortcut, voiceShortcutFromKey, voiceShortcutInputSchema } from "../src/shared/voice-shortcut.ts";

test("normalizes global accelerator order while reserving the quick capture key", () => {
  assert.equal(normalizeVoiceShortcut(DEFAULT_VOICE_SHORTCUT), DEFAULT_VOICE_SHORTCUT);
  assert.equal(normalizeVoiceShortcut("Shift+Ctrl+F6"), "Ctrl+Shift+F6");
  assert.equal(normalizeVoiceShortcut("Ctrl+Shift+Space"), null);
  for (const accelerator of ["A", "Ctrl+V", "Alt+Alt+M", "Ctrl+Alt+Delete", "Meta+Ctrl+M", "Ctrl+Alt+M+J"]) {
    assert.equal(voiceShortcutInputSchema.safeParse({ accelerator, autoSend: false }).success, false, accelerator);
  }
  assert.deepEqual(voiceShortcutInputSchema.parse({ accelerator: null, autoSend: true }), { accelerator: null, autoSend: true });
});

test("uses the pressed keys for a shortcut and leaves reserved keys unassigned", () => {
  const input = { ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, code: "KeyJ" };
  assert.equal(voiceShortcutFromKey(input), "Ctrl+Shift+J");
  assert.equal(voiceShortcutFromKey({ ...input, code: "Space" }), null);
  assert.equal(voiceShortcutFromKey({ ...input, code: "ShiftLeft" }), null);
  assert.equal(voiceShortcutFromKey({ ...input, shiftKey: false, metaKey: true }), null);
});
