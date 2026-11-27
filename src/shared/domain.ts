import { z } from "zod";
import { credentialModeSchema } from "./api-management.ts";

export const reminderWindowSchema = z.object({
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  minutes: z.number().int().min(5).max(240)
}).strict().refine(window => {
  const duration = Date.parse(window.endAt) - Date.parse(window.startAt);
  return duration >= window.minutes * 60_000 && duration <= 86_400_000;
}, "提醒时段必须能容纳安排，且不超过一天");

export const scheduleEventSchema = z
  .object({
    id: z.string().uuid(),
    title: z.string().trim().min(1).max(160),
    location: z.string().trim().max(160).default(""),
    notes: z.string().trim().max(4000).default(""),
    startAt: z.string().datetime(),
    endAt: z.string().datetime(),
    tentative: z.boolean().default(false),
    timetableCourseId: z.string().min(1).max(240).optional(),
    color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
    colorOpacity: z.number().min(0).max(100).optional(),
    lightCourse: z.boolean().optional(),
    annotation: z.enum(["normal", "focus", "exam"]).optional(),
    annotationNote: z.string().trim().max(1000).optional(),
    layer: z.enum(["base", "overlay"]).optional(),
    parentEventId: z.string().uuid().optional(),
    autoDelete: z.boolean().optional(),
    source: z.enum(["manual", "assistant"]).optional(),
    reminder: z.object({
      window: reminderWindowSchema.optional(),
      waiting: z.literal(true).optional(),
      deliveredAt: z.string().datetime().optional()
    }).strict().optional()
  })
  .strict();

export type ScheduleEvent = z.infer<typeof scheduleEventSchema>;

export const scheduleEventInputSchema = scheduleEventSchema.omit({ id: true }).extend({
  id: z.string().uuid().optional(),
  tentative: z.boolean().optional()
});

export type ScheduleEventInput = z.infer<typeof scheduleEventInputSchema>;

export const noteSummarySchema = z
  .object({
    id: z.string().min(1).max(500),
    title: z.string().min(1).max(240),
    excerpt: z.string().max(280),
    updatedAt: z.string().datetime(),
    relativePath: z.string().default("")
  })
  .strict();

export type NoteSummary = z.infer<typeof noteSummarySchema>;

export const noteDocumentSchema = noteSummarySchema
  .extend({
    content: z.string().max(1_000_000),
    frontmatter: z.string().max(200_000).default("")
  })
  .strict();

export type NoteDocument = z.infer<typeof noteDocumentSchema>;

export const noteInputSchema = z
  .object({
    id: z.string().max(500).regex(/^[a-zA-Z0-9_-]+$/).optional(),
    title: z.string().trim().min(1).max(240),
    content: z.string().max(1_000_000),
    frontmatter: z.string().max(200_000).optional()
  })
  .strict();

export type NoteInput = z.infer<typeof noteInputSchema>;

export const noteCaptureInputSchema = z
  .object({
    text: z.string().trim().min(1).max(8000)
  })
  .strict();

export type NoteCaptureInput = z.infer<typeof noteCaptureInputSchema>;

export const notesSourceSchema = z
  .object({
    mode: z.enum(["local", "obsidian"]),
    directory: z.string(),
    vaultName: z.string().nullable()
  })
  .strict();

export type NotesSource = z.infer<typeof notesSourceSchema>;

export const aiSettingsSchema = z
  .object({
    baseUrl: z.string().url(),
    model: z.string().trim().min(1).max(120),
    protocol: z.enum(["chat", "responses"]).optional(),
    learnMemory: z.boolean().optional(),
    enabled: z.boolean().optional(),
    credentialMode: credentialModeSchema.exclude(["shared"]).optional(),
    hasStoredKey: z.boolean().optional(),
    environmentVariable: z.string().optional(),
    credentialError: z.string().optional(),
    apiKeyConfigured: z.boolean()
  })
  .strict();

export type AiSettings = z.infer<typeof aiSettingsSchema>;

export const aiSettingsInputSchema = z
  .object({
    baseUrl: z.string().url(),
    model: z.string().trim().min(1).max(120),
    protocol: z.enum(["chat", "responses"]).optional(),
    learnMemory: z.boolean().optional(),
    enabled: z.boolean().optional(),
    credentialMode: credentialModeSchema.exclude(["shared"]).optional(),
    apiKey: z.string().max(4096).optional(),
    clearApiKey: z.boolean().optional()
  })
  .strict();

export type AiSettingsInput = z.infer<typeof aiSettingsInputSchema>;

export const aiMessageSchema = z
  .object({
    role: z.enum(["user", "assistant"]),
    content: z.string().trim().min(1).max(20_000)
  })
  .strict();

export type AiMessage = z.infer<typeof aiMessageSchema>;

export const promotedChatSchema = z.object({
  id: z.string().uuid(),
  messages: z.array(aiMessageSchema.extend({ at: z.string().datetime().optional() })).min(2),
}).strict();
export type PromotedChat = z.infer<typeof promotedChatSchema>;

export const aiChatInputSchema = z
  .object({
    messages: z.array(aiMessageSchema).min(1).max(30),
    session: z.object({ conversationId: z.string().uuid(), turnId: z.string().uuid() }).strict().optional(),
  })
  .strict();

export type AiChatInput = z.infer<typeof aiChatInputSchema>;

export const aiFollowUpSchema = z.object({
  quote: z.string().trim().min(1).max(6_000),
  messages: z.array(aiMessageSchema).min(1).max(12),
  session: aiChatInputSchema.shape.session,
}).strict();
export type AiFollowUpInput = z.infer<typeof aiFollowUpSchema>;

export interface AiChatResult {
  news?: import("./news").NewsResult;
  ok: boolean;
  text?: string;
  error?: string;
  receipts?: { label: string; id?: string; kind: "schedule" | "notes" | "course" | "navigation" | "focus" }[];
  proposalId?: string;
  proposals?: string[];
  proposalDetails?: string[];
  sources?: { id: string; title: string; score: number; hops: number }[];
  navigation?: import("./bridge").StudioView | "settings";
}
