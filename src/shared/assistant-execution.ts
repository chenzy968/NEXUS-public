import { z } from "zod";

export const assistantExecutionModeSchema = z.enum(["confirm", "direct"]);
export type AssistantExecutionMode = z.infer<typeof assistantExecutionModeSchema>;
