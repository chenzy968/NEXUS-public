import { z } from "zod";

export const DEFAULT_VOICE_SHORTCUT = "Ctrl+Alt+M";
const modifiers = ["Ctrl", "Alt", "Shift"];
const mainKey = /^(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Space)$/;

export function normalizeVoiceShortcut(value: string): string | null {
  const parts = value.trim().split("+");
  const key = parts.pop();
  if (!key || !mainKey.test(key) || parts.length < 2 ||
    new Set(parts).size !== parts.length || parts.some(part => !modifiers.includes(part))) return null;
  // Ctrl+Shift+Space already belongs to NEXUS quick capture.
  if (key === "Space" && parts.includes("Ctrl") && parts.includes("Shift") && !parts.includes("Alt")) return null;
  return [...modifiers.filter(part => parts.includes(part)), key].join("+");
}

export function voiceShortcutFromKey(event: Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">): string | null {
  if (event.metaKey) return null;
  const key = /^(?:Key|Digit)([A-Z0-9])$/.exec(event.code)?.[1] ?? event.code;
  return normalizeVoiceShortcut([
    ...(event.ctrlKey ? ["Ctrl"] : []),
    ...(event.altKey ? ["Alt"] : []),
    ...(event.shiftKey ? ["Shift"] : []),
    key,
  ].join("+"));
}

export const voiceShortcutInputSchema = z.object({
  accelerator: z.string().max(40).transform((value, context) => {
    const normalized = normalizeVoiceShortcut(value);
    if (normalized) return normalized;
    context.addIssue({ code: z.ZodIssueCode.custom, message: "请选择有效的组合键。" });
    return z.NEVER;
  }).nullable(),
  autoSend: z.boolean(),
  deviceId: z.string().min(1).max(512).optional(),
}).strict();

export type VoiceShortcutInput = z.infer<typeof voiceShortcutInputSchema>;
export interface VoiceShortcutState extends VoiceShortcutInput {
  configured: boolean;
  registered: boolean;
}
