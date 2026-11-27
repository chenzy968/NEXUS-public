import test from "node:test";
import assert from "node:assert/strict";
import {
  adjacentProfileStep,
  currentProfileStep,
  initialProfileIntro,
  profileStepProgress,
  profileSteps,
} from "../src/shared/profile-flow.ts";
import {
  emptyProfileDraft,
  MINI_ITEMS,
  PROFILE_QUESTIONS,
} from "../src/shared/profile-questionnaire.ts";
import {
  DEFAULT_FONT_FAMILY,
  fontFamilyWithFallback,
} from "../src/shared/typography.ts";

test("offers the optional introduction only on a fresh profile and honors later skips", () => {
  assert.equal(initialProfileIntro(null, false), "pending");
  assert.equal(initialProfileIntro("pending", true), "pending");
  assert.equal(initialProfileIntro("handled", true), "handled");
  assert.equal(initialProfileIntro("handled", false), "handled");
  assert.equal(initialProfileIntro(null, true), "handled");
});
test("creates one question per screen, with separate optional personality branches", () => {
  const draft = emptyProfileDraft(),
    basic = profileSteps(draft);
  assert.equal(basic.length, PROFILE_QUESTIONS.length + 2);
  assert.equal(currentProfileStep(draft).id, "name");
  assert.equal(adjacentProfileStep(draft, "personality-mode", 1), "review");
  const self = { ...draft, personalityMode: "self" as const };
  assert.equal(
    adjacentProfileStep(self, "personality-mode", 1),
    "personality-self",
  );
  assert.equal(adjacentProfileStep(self, "personality-self", 1), "review");
  assert.equal(
    profileSteps(self).filter((step) => step.kind === "mini").length,
    0,
  );
  const mini = { ...draft, personalityMode: "mini" as const };
  assert.equal(
    profileSteps(mini).filter((step) => step.kind === "mini").length,
    MINI_ITEMS.length,
  );
  assert.equal(adjacentProfileStep(mini, "mini-e1", -1), "personality-mode");
});
test("resumes known steps, tolerates removed steps, and keeps branch progress monotonic", () => {
  const draft = { ...emptyProfileDraft(), cursor: "identity" };
  assert.equal(currentProfileStep(draft).id, "identity");
  assert.equal(
    currentProfileStep({ ...draft, cursor: "removed-extension" }).id,
    "name",
  );
  for (const mode of ["skip", "self", "mini"] as const) {
    const values = profileSteps({ ...draft, personalityMode: mode }).map(
      (step) => profileStepProgress(step).value,
    );
    assert.ok(
      values.every(
        (value, i) =>
          value >= 0 && value <= 100 && (i === 0 || value >= values[i - 1]),
      ),
    );
    assert.equal(values.at(-1), 100);
  }
});
test("uses YaHei for defaults and as the fallback for unknown explicit font families", () => {
  for (const family of [
    undefined,
    "",
    "inherit",
    "sans-serif",
    "system-ui",
    "monospace",
  ])
    assert.equal(fontFamilyWithFallback(family), DEFAULT_FONT_FAMILY);
  assert.match(
    fontFamilyWithFallback('"Unavailable Font", sans-serif'),
    /^"Unavailable Font", "Microsoft YaHei"/,
  );
  assert.match(fontFamilyWithFallback("Arial"), /^Arial, "Microsoft YaHei"/);
  assert.equal(
    fontFamilyWithFallback('"Microsoft YaHei", sans-serif'),
    '"Microsoft YaHei", sans-serif',
  );
});
