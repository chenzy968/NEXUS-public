import { z } from "zod";
import { noteDocumentSchema } from "./domain.ts";

export const knowledgeRecordSchema = z.object({
  note: noteDocumentSchema,
  origin: z.enum(["questionnaire", "conversation"]),
  key: z.string().max(600),
  history: z.array(z.object({ at: z.string(), title: z.string(), content: z.string().max(1_000_000) })).max(8).default([]),
}).strict();
export type KnowledgeRecord = z.infer<typeof knowledgeRecordSchema>;
export const knowledgeRecordInputSchema = z.object({ id:z.string().min(1).max(500), title:z.string().trim().min(1).max(240), content:z.string().max(1_000_000) }).strict();
export function isKnowledgeRecordId(id: string) { return id.startsWith("profile:") || id.startsWith("memory:"); }
export function isLegacyQuestionnaire(content: string) {
  return /^填写时间：[^\n]+\n+来源：(?:NEXUS 可选问卷|\[Mini-IPIP 官方题目\])/.test(content.trim());
}
export function isLegacyConversation(content: string) {
  return /^- \d{4}[/年.-]\d{1,2}[/月.-]\d{1,2}.*? · [^]*?\n\s*> 原话：/.test(content.trim());
}
