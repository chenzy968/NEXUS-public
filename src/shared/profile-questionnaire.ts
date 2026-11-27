import { z } from "zod";
import type { NotesSource } from "./domain.ts";

export const PROFILE_GROUPS = [
  { id: "about", title: "我的基本资料" },
  { id: "goals", title: "我的目标与学习重点" },
  { id: "routine", title: "我的作息与专注" },
  { id: "learning", title: "我的学习安排偏好" },
  { id: "assistant", title: "我的助手使用偏好" },
  { id: "personality", title: "我的人格自述" },
  { id: "mini", title: "我的 Mini-IPIP 自评" },
] as const;
export type ProfileGroup = (typeof PROFILE_GROUPS)[number]["id"];
export const PROFILE_QUESTIONS = [
  {
    id: "name",
    group: "about",
    label: "怎么称呼你？",
    placeholder: "名字或昵称",
  },
  {
    id: "identity",
    group: "about",
    label: "你目前在做什么？",
    placeholder: "如专业、年级或工作方向",
  },
  {
    id: "shortGoal",
    group: "goals",
    label: "近期想完成什么？",
    placeholder: "如这学期或这个月的目标",
  },
  {
    id: "longGoal",
    group: "goals",
    label: "更长期的目标是什么？",
    placeholder: "暂时没有也可以留空",
  },
  {
    id: "priorities",
    group: "goals",
    label: "哪些课程或事情更重要？",
    placeholder: "想优先投入的科目、考试或项目",
  },
  {
    id: "routine",
    group: "routine",
    label: "平常的作息是怎样的？",
    placeholder: "如起床、午休、睡觉时间",
  },
  {
    id: "focus",
    group: "routine",
    label: "什么时候最容易专注？",
    placeholder: "时段、地点或环境",
  },
  {
    id: "distractions",
    group: "routine",
    label: "哪些情况容易打断你？",
    placeholder: "如通知、噪声、临时安排",
  },
  {
    id: "study",
    group: "learning",
    label: "喜欢怎样安排学习和休息？",
    placeholder: "如每次 40 分钟，休息 10 分钟；也可写不喜欢的安排",
  },
  {
    id: "reply",
    group: "assistant",
    label: "希望 AI 怎样回答你？",
    placeholder: "如先说结论、简短一些、需要时再展开",
  },
  {
    id: "reminders",
    group: "assistant",
    label: "希望怎样收到提醒？",
    placeholder: "如提前多久、哪些时段免打扰",
  },
  {
    id: "boundaries",
    group: "assistant",
    label: "哪些事情需要先问过你？",
    placeholder: "如调整重要安排、记录某类信息",
  },
] as const;

export const MINI_SOURCE = "https://ipip.ori.org/MiniIPIPKey.htm";
export const MINI_VERSION = "mini-ipip-nexus-zh-v1";
export const MINI_FACTORS = [
  { id: "E", label: "外向性" },
  { id: "A", label: "宜人性" },
  { id: "C", label: "尽责性" },
  { id: "N", label: "情绪波动倾向" },
  { id: "O", label: "思维与想象" },
] as const;
// NEXUS translations of the public-domain items; keys follow the official IPIP table.
export const MINI_ITEMS = [
  {
    id: "e1",
    factor: "E",
    text: "聚会时，我常常是活跃气氛的人。",
    reverse: false,
  },
  { id: "a1", factor: "A", text: "我能体谅别人的感受。", reverse: false },
  {
    id: "c1",
    factor: "C",
    text: "该做的杂事，我通常会马上做完。",
    reverse: false,
  },
  { id: "n1", factor: "N", text: "我的情绪经常起伏。", reverse: false },
  { id: "o1", factor: "O", text: "我的想象力很丰富。", reverse: false },
  {
    id: "e2",
    factor: "E",
    text: "聚会时，我会和许多不同的人交谈。",
    reverse: false,
  },
  { id: "a2", factor: "A", text: "我能感受到别人的情绪。", reverse: false },
  { id: "c2", factor: "C", text: "我喜欢井然有序。", reverse: false },
  { id: "n2", factor: "N", text: "我容易心烦。", reverse: false },
  {
    id: "o2",
    factor: "O",
    text: "理解抽象的想法对我来说有些困难。",
    reverse: true,
  },
  { id: "e3", factor: "E", text: "我平时话不多。", reverse: true },
  { id: "a3", factor: "A", text: "我对其他人并不太感兴趣。", reverse: true },
  { id: "c3", factor: "C", text: "我经常忘记把东西放回原处。", reverse: true },
  { id: "n3", factor: "N", text: "大多数时候，我都比较放松。", reverse: true },
  { id: "o3", factor: "O", text: "我对抽象的想法不感兴趣。", reverse: true },
  { id: "e4", factor: "E", text: "在人群中，我通常不太显眼。", reverse: true },
  { id: "a4", factor: "A", text: "我对别人的难题不太感兴趣。", reverse: true },
  { id: "c4", factor: "C", text: "我常把事情弄得杂乱。", reverse: true },
  { id: "n4", factor: "N", text: "我很少感到低落。", reverse: true },
  { id: "o4", factor: "O", text: "我的想象力不太好。", reverse: true },
] as const;
export const MINI_CHOICES = [
  "很不符合",
  "不太符合",
  "不确定",
  "比较符合",
  "很符合",
];
const questionId = z.enum(
  PROFILE_QUESTIONS.map((item) => item.id) as [
    (typeof PROFILE_QUESTIONS)[number]["id"],
    ...(typeof PROFILE_QUESTIONS)[number]["id"][],
  ],
);
const miniId = z.enum(
  MINI_ITEMS.map((item) => item.id) as [
    (typeof MINI_ITEMS)[number]["id"],
    ...(typeof MINI_ITEMS)[number]["id"][],
  ],
);
export const profileGroupSchema = z.enum(
  PROFILE_GROUPS.map((item) => item.id) as [ProfileGroup, ...ProfileGroup[]],
);
export const profileDraftSchema = z
  .object({
    cursor: z.string().max(80).default("name"),
    version: z.literal(1).default(1),
    answers: z.record(questionId, z.string().trim().max(1200)).default({}),
    personalityMode: z.enum(["skip", "self", "mini"]).default("skip"),
    personalityText: z.string().trim().max(500).default(""),
    miniAnswers: z.record(miniId, z.number().int().min(1).max(5)).default({}),
    includeGroups: z
      .array(profileGroupSchema)
      .max(PROFILE_GROUPS.length)
      .refine((groups) => new Set(groups).size === groups.length)
      .default(PROFILE_GROUPS.map((group) => group.id)),
  })
  .strict();
export type ProfileDraft = z.infer<typeof profileDraftSchema>;
export interface ProfileNotePreview {
  group: ProfileGroup;
  title: string;
  content: string;
}
export interface ProfileQuestionnaireState {
  draft: ProfileDraft;
  sourceKey: string;
  source: NotesSource;
  savedAt?: string;
}
export const profileDraftInputSchema = z
  .object({
    sourceKey: z.string().regex(/^[0-9a-f]{64}$/),
    draft: profileDraftSchema,
  })
  .strict();
export const profilePublishInputSchema = profileDraftInputSchema.extend({
  groups: z
    .array(profileGroupSchema)
    .min(1)
    .max(PROFILE_GROUPS.length)
    .refine((groups) => new Set(groups).size === groups.length),
});
export type ProfilePublishInput = z.infer<typeof profilePublishInputSchema>;
export interface ProfilePublishResult {
  notes: { id: string; title: string; group: ProfileGroup }[];
  preservedEdits: number;
  savedAt: string;
}
export function emptyProfileDraft(): ProfileDraft {
  return profileDraftSchema.parse({});
}
export function scoreMini(answers: ProfileDraft["miniAnswers"]) {
  return MINI_FACTORS.map((factor) => {
    const items = MINI_ITEMS.filter((item) => item.factor === factor.id);
    const answered = items.filter((item) => answers[item.id] !== undefined);
    return {
      ...factor,
      answered: answered.length,
      total: items.length,
      score:
        answered.length === items.length
          ? items.reduce(
              (sum, item) =>
                sum +
                (item.reverse ? 6 - answers[item.id]! : answers[item.id]!),
              0,
            )
          : null,
    };
  });
}
export function buildProfileNotes(input: ProfileDraft): ProfileNotePreview[] {
  const draft = profileDraftSchema.parse(input),
    notes: ProfileNotePreview[] = [];
  for (const group of PROFILE_GROUPS.filter(
    (group) => !["personality", "mini"].includes(group.id),
  )) {
    const questions = PROFILE_QUESTIONS.filter(
      (item) => item.group === group.id && draft.answers[item.id]?.trim(),
    );
    if (!questions.length) continue;
    notes.push({
      group: group.id,
      title: group.title,
      content: [
        "来源：NEXUS 可选问卷 · 用户自述",
        ...questions.map(
          (item) => `## ${item.label}\n\n${draft.answers[item.id]}`,
        ),
      ].join("\n\n"),
    });
  }
  if (draft.personalityMode === "self" && draft.personalityText) {
    notes.push({
      group: "personality",
      title: "我的人格自述",
      content: `来源：NEXUS 可选问卷 · 用户直接填写\n\n${draft.personalityText}\n\n这是用户自述的已有结果，未在 NEXUS 中进行测试；不换算为大五人格得分。`,
    });
  }
  if (
    draft.personalityMode === "mini" &&
    Object.keys(draft.miniAnswers).length
  ) {
    const scores = scoreMini(draft.miniAnswers),
      answered = MINI_ITEMS.filter(
        (item) => draft.miniAnswers[item.id] !== undefined,
      );
    notes.push({
      group: "mini",
      title: "我的 Mini-IPIP 自评",
      content: [
        `来源：[Mini-IPIP 官方题目](${MINI_SOURCE}) · NEXUS 自译版\n版本：${MINI_VERSION}\n已回答 ${answered.length}/20 题。`,
        "结果为本次问卷自评，不是确定的人格事实。自译版未经中文效度验证，不提供人群百分位，也不换算 MBTI。",
        "## 分量表原始得分\n\n每个维度 4 题，完整作答后总分范围为 4–20；反向题按 6 减作答值计分，缺答不补分。\n\n" +
          scores
            .map(
              (factor) =>
                `- ${factor.label}：${factor.score === null ? `未计分（已答 ${factor.answered}/4）` : `${factor.score}/20`}`,
            )
            .join("\n"),
        "## 原始回答\n\n" +
          answered
            .map(
              (item) =>
                `- [${item.id}] ${item.text}\n  回答：${draft.miniAnswers[item.id]}（${MINI_CHOICES[draft.miniAnswers[item.id]! - 1]}）`,
            )
            .join("\n"),
        "题目与量表为 IPIP 公有领域材料；本地计分，无需调用模型。",
      ].join("\n\n"),
    });
  }
  return notes;
}
