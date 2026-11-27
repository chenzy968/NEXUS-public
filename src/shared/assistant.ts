import { z } from "zod";
import { reminderWindowSchema, scheduleEventInputSchema } from "./domain.ts";

export const assistantPages = {
  ai: "AI 助手", schedule: "日程", notes: "笔记", knowledge: "知识库",
  layout: "布局", focus: "专注", api: "API 管理", settings: "设置",
} as const;
const assistantPageSchema = z.enum(["ai", "schedule", "notes", "knowledge", "layout", "focus", "api", "settings"]);

const noteId = z
  .string()
  .min(1)
  .max(500)
  .regex(/^[a-zA-Z0-9_-]+$/);
const knowledgeId = z.union([noteId,z.string().max(500).regex(/^(?:understanding|source|memory|profile):[a-zA-Z0-9_-]+$/)]);
const memoryId = z.union([noteId,z.string().max(500).regex(/^memory:[a-zA-Z0-9_-]+$/)]);
export const assistantActionSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("schedule.create"),
      event: scheduleEventInputSchema.omit({
        id: true,
        timetableCourseId: true,
        source: true,
        lightCourse: true,
      }).extend({ reminder: z.object({ window: reminderWindowSchema.optional() }).strict().optional() }),
    })
    .strict(),
  z
    .object({
      type: z.literal("schedule.update"),
      id: z.string().uuid(),
      changes: scheduleEventInputSchema
        .omit({
          id: true,
          timetableCourseId: true,
          source: true,
          lightCourse: true,
          reminder: true,
        })
        .partial(),
    })
    .strict(),
  z
    .object({ type: z.literal("schedule.remove"), id: z.string().uuid() })
    .strict(),
  z
    .object({
      type: z.literal("note.create"),
      title: z.string().trim().min(1).max(240),
      content: z.string().max(20_000),
      relatedIds: z.array(noteId).max(8).default([]),
    })
    .strict(),
  z
    .object({
      type: z.literal("note.append"),
      id: noteId,
      content: z.string().trim().min(1).max(8000),
    })
    .strict(),
  z.object({ type: z.literal("note.remove"), id: noteId }).strict(),
  z
    .object({
      type: z.literal("course.mark"),
      courseId: z.string().min(1).max(240),
      lightCourse: z.boolean(),
    })
    .strict(),
  z
    .object({
      type: z.literal("navigate"),
      view: assistantPageSchema,
    })
    .strict(),
  z.object({
    type: z.literal("focus.control"),
    command: z.enum(["start", "pause", "resume", "stop"]),
  }).strict(),
]);
export type AssistantAction = z.infer<typeof assistantActionSchema>;
export const conversationFactSchema = z.object({
  title: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(2000),
  evidence: z.string().trim().min(2).max(1000),
  existingId: memoryId.optional(),
  relatedIds: z.array(knowledgeId).max(6).default([]),
}).strict();
export type ConversationFact = z.infer<typeof conversationFactSchema>;
export const assistantPlanSchema = z
  .object({
    reply: z.string().min(1).max(12_000),
    actions: z.array(assistantActionSchema).max(8).default([]),
    mentionedIds: z.array(knowledgeId).max(8).default([]),
    memory: conversationFactSchema.optional(),
  })
  .strict();
export const retrievalPlanSchema = z
  .object({
    query: z.string().max(1000),
    importance: z.number().min(0).max(1),
    depth: z.number().int().min(0).max(2),
  })
  .strict();

export function parseModelJson(text: string): unknown {
  const value = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  return JSON.parse(value);
}
export function actionLabel(action: AssistantAction): string {
  switch (action.type) {
    case "schedule.create":
      return `添加${action.event.reminder ? "提醒" : "日程"}：${action.event.title}`;
    case "schedule.update":
      return `修改日程${action.changes.title ? `：${action.changes.title}` : ""}`;
    case "schedule.remove":
      return "删除日程";
    case "note.create":
      return `记录：${action.title}`;
    case "note.append":
      return "追加笔记";
    case "note.remove":
      return "删除笔记";
    case "course.mark":
      return action.lightCourse ? "标记为水课" : "取消水课标记";
    case "navigate":
      return `打开${assistantPages[action.view]}`;
    case "focus.control":
      return `${{ start: "开始", pause: "暂停", resume: "继续", stop: "结束" }[action.command]}专注`;
  }
}
// Only explicit additions may run immediately. Changes/removals require the visible proposal button.
export function mayRunImmediately(
  action: AssistantAction,
  userText: string,
): boolean {
  if (action.type === "navigate")
    return /打开|切换|看看|显示|去.*页/.test(userText);
  if (action.type === "schedule.create")
    return (
      (!action.event.reminder || /提醒/.test(userText)) &&
      /明天|后天|今天|今晚|今早|明早|明晚|周[一二三四五六日天]|星期|\d+[号日点:：]|日程|安排|提醒/.test(
        userText,
      ) && !/[？?]|怎么|如何|能不能|举例|比如|假如|假设|如果/.test(userText)
    );
  if (action.type === "note.create")
    return (
      /记住|记下来|记录|写进|存到|保存|笔记|记一下/.test(userText) &&
      !/比如|假如|假设|[？?]/.test(userText)
    );
  return false;
}
