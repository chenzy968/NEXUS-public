import {
  MINI_ITEMS,
  PROFILE_QUESTIONS,
  type ProfileDraft,
} from "./profile-questionnaire.ts";
export const PROFILE_INTRO_KEY = "nexus.profile-intro.v1";
export function initialProfileIntro(
  value: string | null,
  themeConfigured: boolean,
): "pending" | "handled" {
  if (value === "pending" || value === "handled") return value;
  return themeConfigured ? "handled" : "pending";
}
export type ProfileStep =
  | {
      id: string;
      kind: "question";
      question: (typeof PROFILE_QUESTIONS)[number];
    }
  | { id: "personality-mode"; kind: "mode" }
  | { id: "personality-self"; kind: "self" }
  | {
      id: string;
      kind: "mini";
      item: (typeof MINI_ITEMS)[number];
      index: number;
    }
  | { id: "review"; kind: "review" };
/** The shared manifest owns question order; presentation and motion are independent. */
export function profileSteps(draft: ProfileDraft): ProfileStep[] {
  const steps: ProfileStep[] = PROFILE_QUESTIONS.map((question) => ({
    id: question.id,
    kind: "question",
    question,
  }));
  steps.push({ id: "personality-mode", kind: "mode" });
  if (draft.personalityMode === "self")
    steps.push({ id: "personality-self", kind: "self" });
  if (draft.personalityMode === "mini")
    steps.push(
      ...MINI_ITEMS.map((item, index) => ({
        id: `mini-${item.id}`,
        kind: "mini" as const,
        item,
        index,
      })),
    );
  steps.push({ id: "review", kind: "review" });
  return steps;
}
export function currentProfileStep(draft: ProfileDraft): ProfileStep {
  return (
    profileSteps(draft).find((step) => step.id === draft.cursor) ??
    profileSteps(draft)[0]
  );
}
export function adjacentProfileStep(
  draft: ProfileDraft,
  id: string,
  direction: 1 | -1,
): string {
  const steps = profileSteps(draft),
    index = steps.findIndex((step) => step.id === id);
  return steps[Math.max(0, Math.min(steps.length - 1, index + direction))].id;
}
export function profileStepProgress(step: ProfileStep): {
  value: number;
  label: string;
} {
  if (step.kind === "question") {
    const index = PROFILE_QUESTIONS.findIndex(
      (question) => question.id === step.id,
    );
    return {
      value: ((index + 1) / PROFILE_QUESTIONS.length) * 70,
      label: `个人偏好 · ${index + 1}/${PROFILE_QUESTIONS.length}`,
    };
  }
  if (step.kind === "mode") return { value: 70, label: "性格信息 · 可选" };
  if (step.kind === "self") return { value: 85, label: "已有的人格结果" };
  if (step.kind === "mini")
    return {
      value: 70 + ((step.index + 1) / MINI_ITEMS.length) * 25,
      label: `自评 · ${step.index + 1}/${MINI_ITEMS.length}`,
    };
  return { value: 100, label: "保存预览" };
}
