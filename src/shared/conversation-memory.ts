import { z } from "zod";

export const conversationTurnSchema = z.object({
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  at: z.string().datetime(),
  user: z.string().min(1).max(20_000),
  assistant: z.string().min(1).max(20_000),
}).strict();
export type ConversationTurn = z.infer<typeof conversationTurnSchema>;

export const chatSyncRequest = "capability:conversation-turns/v1/";
export const chatSyncSequence = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const mobileConversationTurnSchema = conversationTurnSchema.extend({ sequence: chatSyncSequence.positive() });
export type MobileConversationTurn = z.infer<typeof mobileConversationTurnSchema>;
export const chatSyncBatchSchema = z.object({
  type: z.literal("conversation-turns"),
  after: chatSyncSequence,
  turns: z.array(mobileConversationTurnSchema).min(1).max(6),
}).strict();

export interface ConversationSummary {
  id: string;
  title: string;
  at: string;
  source: "desktop" | "island" | "android";
}

export interface ConversationHistory {
  turns: ConversationTurn[];
  before: number | null;
}
