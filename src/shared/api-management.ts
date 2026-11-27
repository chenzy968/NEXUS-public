import { z } from "zod";
import type { AiSettings } from "./domain.ts";
import type { VoiceSettings } from "./voice.ts";
import type { EmbeddingSettings } from "./knowledge.ts";
export const credentialModeSchema = z.enum(["stored", "environment", "none", "shared"]);
export type CredentialMode = z.infer<typeof credentialModeSchema>;
export interface CredentialStatus {
  credentialMode?: CredentialMode;
  hasStoredKey?: boolean;
  environmentVariable?: string;
  sharedSource?: Exclude<CredentialMode, "shared">;
  credentialError?: string;
  enabled?: boolean;
}
export const apiServiceSchema = z.enum(["chat", "voice", "embedding", "plugin", "news"]);
export type ApiService = z.infer<typeof apiServiceSchema>;
export const apiPolicySchema = z.object({ requestsEnabled: z.boolean().default(true) }).strict();
export type ApiPolicy = z.infer<typeof apiPolicySchema>;
export const apiRequestEntrySchema = z.object({
  id: z.string().uuid(), service: apiServiceSchema, origin: z.string(), at: z.string(), durationMs: z.number(),
  status: z.number().optional(), outcome: z.enum(["success", "failed", "cancelled"]),
  trigger: z.enum(["feature", "test"]), credentialSource: credentialModeSchema
}).strict();
export type ApiRequestEntry = z.infer<typeof apiRequestEntrySchema>;
export interface ApiManagerSnapshot {
  policy: ApiPolicy;
  chat: AiSettings;
  voice: VoiceSettings;
  embedding: EmbeddingSettings;
  plugins: {
    id: string;
    name: string;
    baseUrl: string;
    enabled: boolean;
    apiKeyConfigured: boolean;
    authType: string;
  }[];
  requests: ApiRequestEntry[];
  activeRequests: number;
}
export interface ApiTestResult {
  ok: boolean;
  message: string;
  durationMs: number;
  status?: number;
}
export const apiPluginUpdateSchema = z.object({ pluginId: z.string().regex(/^forge-[a-z0-9][a-z0-9-]{1,48}$/), enabled: z.boolean().optional(), clearApiKey: z.boolean().optional() }).strict();
/** Only these exact provider origins can use a named environment variable. */
export function environmentKeyName(baseUrl: string): string | undefined {
  const origin = new URL(baseUrl).origin;
  if (origin === "https://api.deepseek.com")
    return "DEEPSEEK_API_KEY";
  if (origin === "https://api.openai.com")
    return "OPENAI_API_KEY";
  if (["https://dashscope.aliyuncs.com", "https://dashscope-intl.aliyuncs.com"].includes(origin))
    return "DASHSCOPE_API_KEY";
  return undefined;
}
export function selectApiKey(mode: Exclude<CredentialMode, "shared">, baseUrl: string, storedKey: () => string | null, environment: (name: string) => string | undefined): string | null {
  if (mode === "none")
    return null;
  if (mode === "stored")
    return storedKey();
  const name = environmentKeyName(baseUrl);
  if (!name)
    throw new Error("这个服务地址不支持环境变量密钥，请手动填写。");
  return environment(name)?.trim() || null;
}
export function isLocalApi(baseUrl: string): boolean { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseUrl).hostname); }
