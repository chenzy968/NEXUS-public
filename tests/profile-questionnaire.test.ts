import test from "node:test";
import assert from "node:assert/strict";
import {
  buildProfileNotes,
  emptyProfileDraft,
  MINI_ITEMS,
  PROFILE_QUESTIONS,
  profileDraftSchema,
  profilePublishInputSchema,
  scoreMini,
} from "../src/shared/profile-questionnaire.ts";

test("optional questionnaires start empty and never require answers or a personality test", () => {
  const draft = emptyProfileDraft();
  assert.equal(PROFILE_QUESTIONS.length, 12);
  assert.equal(draft.personalityMode, "skip");
  assert.deepEqual(buildProfileNotes(draft), []);
  assert.equal(profileDraftSchema.safeParse(draft).success, true);
  assert.equal(
    buildProfileNotes({ ...draft, answers: { focus: "晚上在图书馆" } }).length,
    1,
  );
  assert.equal(
    profilePublishInputSchema.safeParse({
      sourceKey: "a".repeat(64),
      draft,
      groups: [],
    }).success,
    false,
  );
});
test("existing MBTI and other personality labels are preserved as self-report without generating Big Five scores", () => {
  const draft = {
    ...emptyProfileDraft(),
    personalityMode: "self" as const,
    personalityText: "ENFP-T；以前也测过九型 7w6",
    miniAnswers: { e1: 5 },
  };
  const notes = buildProfileNotes(draft);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].group, "personality");
  assert.match(notes[0].content, /ENFP-T；以前也测过九型 7w6/);
  assert.match(notes[0].content, /用户直接填写/);
  assert.match(notes[0].content, /不换算/);
  assert.ok(!notes[0].content.includes("原始得分"));
  assert.deepEqual(
    buildProfileNotes({ ...draft, personalityMode: "skip" }),
    [],
  );
});
test("scores complete factors using positive and reversed keys, with no missing-answer imputation", () => {
  assert.equal(MINI_ITEMS.length, 20);
  const allHigh = Object.fromEntries(
    MINI_ITEMS.map((item) => [item.id, item.reverse ? 1 : 5]),
  );
  assert.ok(scoreMini(allHigh).every((factor) => factor.score === 20));
  const allLow = Object.fromEntries(
    MINI_ITEMS.map((item) => [item.id, item.reverse ? 5 : 1]),
  );
  assert.ok(scoreMini(allLow).every((factor) => factor.score === 4));
  const allOnes = Object.fromEntries(MINI_ITEMS.map((item) => [item.id, 1]));
  assert.equal(
    scoreMini(allOnes).find((factor) => factor.id === "O")?.score,
    16,
  );
  const partial = scoreMini({ e1: 5, e2: 4, e3: 1 });
  assert.equal(partial[0].score, null);
  assert.equal(partial[0].answered, 3);
  assert.equal(partial[1].score, null);
});
test("partial self-assessments retain raw answers, translation provenance and unscored factors", () => {
  const notes = buildProfileNotes({
    ...emptyProfileDraft(),
    personalityMode: "mini",
    personalityText: "INTJ",
    miniAnswers: { e1: 5, e2: 5, e3: 1, e4: 1 },
  });
  assert.equal(notes.length, 1);
  assert.equal(notes[0].group, "mini");
  assert.match(notes[0].content, /已回答 4\/20/);
  assert.match(notes[0].content, /外向性：20\/20/);
  assert.match(notes[0].content, /宜人性：未计分/);
  assert.match(notes[0].content, /\[e1\]/);
  assert.match(notes[0].content, /未经中文效度验证/);
  assert.ok(!notes[0].content.includes("INTJ"));
});
test("rejects unknown questions, answer values, duplicate selections and oversized free text", () => {
  for (const value of [
    { ...emptyProfileDraft(), answers: { secretPath: "x" } },
    { ...emptyProfileDraft(), miniAnswers: { e1: 0 } },
    { ...emptyProfileDraft(), miniAnswers: { e1: 2.5 } },
    { ...emptyProfileDraft(), personalityText: "x".repeat(501) },
    { ...emptyProfileDraft(), includeGroups: ["about", "about"] },
  ])
    assert.equal(profileDraftSchema.safeParse(value).success, false);
  assert.equal(
    profilePublishInputSchema.safeParse({
      sourceKey: "a".repeat(64),
      draft: emptyProfileDraft(),
      groups: ["about"],
      path: "C:/outside.md",
    }).success,
    false,
  );
});
