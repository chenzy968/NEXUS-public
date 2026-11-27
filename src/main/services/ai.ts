import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { z } from "zod";
import { credentialModeSchema, environmentKeyName, isLocalApi, selectApiKey } from "../../shared/api-management";
import { cancelApiRequests, requestApi } from "./api-policy";
import {
  aiSettingsInputSchema,
  type AiChatResult,
  type AiSettings,
  type AiSettingsInput,
} from "../../shared/domain";
import {
  decryptKey,
  encryptKey,
  normalizeEndpoint,
  writeJsonAtomic,
} from "./settings-store";

const DEFAULT_BASE_URL = "https://api.deepseek.com";
const DEFAULT_MODEL = "deepseek-flash";
const storedSettingsSchema = z.object({
  baseUrl: z.string(),
  model: z.string(),
  protocol: z.enum(["chat", "responses"]).optional(),
  learnMemory: z.boolean().optional(),
  encryptedApiKey: z.string().optional(),
  enabled: z.boolean().default(true),
  credentialMode: credentialModeSchema.exclude(["shared"]).default("stored"),
});
type StoredSettings = z.infer<typeof storedSettingsSchema>;
const settingsPath = () => join(app.getPath("userData"), "ai-settings.json");
async function readStoredSettings(): Promise<StoredSettings> {
  try {
    return storedSettingsSchema.parse(
      JSON.parse(await readFile(settingsPath(), "utf8")),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      console.warn("Unable to read AI settings");
    return {
      baseUrl: DEFAULT_BASE_URL,
      model: DEFAULT_MODEL,
      protocol: "chat",
      enabled: true,
      credentialMode: "stored",
    };
  }
}
function protocol(settings: StoredSettings): "chat" | "responses" {
  return (
    settings.protocol ??
    (new URL(settings.baseUrl).hostname === "api.openai.com"
      ? "responses"
      : "chat")
  );
}
function resolveApiKey(settings: StoredSettings): string | null {
  return selectApiKey(settings.credentialMode, settings.baseUrl,
    () => decryptKey(settings.encryptedApiKey), name => process.env[name]);
}
export async function aiCredentials() {
  const settings = await readStoredSettings();
  return {
    baseUrl: normalizeEndpoint(settings.baseUrl),
    model: settings.model,
    protocol: protocol(settings),
    key: resolveApiKey(settings),
    credentialMode: settings.credentialMode,
    enabled: settings.enabled,
  };
}
export async function getAiSettings(): Promise<AiSettings> {
  const stored = await readStoredSettings();
  let configured = false, credentialError: string | undefined;
  try { configured = !!resolveApiKey(stored); } catch { credentialError = "密钥不可用，请重新保存或选择来源。"; }
  if (!configured && stored.encryptedApiKey && stored.credentialMode === "stored") credentialError = "已保存的密钥无法解密，请重新填写。";
  return {
    baseUrl: normalizeEndpoint(stored.baseUrl),
    model: stored.model,
    protocol: protocol(stored),
    learnMemory: stored.learnMemory ?? true,
    enabled: stored.enabled,
    credentialMode: stored.credentialMode,
    hasStoredKey: !!stored.encryptedApiKey,
    environmentVariable: stored.credentialMode === "environment" ? environmentKeyName(stored.baseUrl) : undefined,
    credentialError,
    apiKeyConfigured: configured,
  };
}
export async function saveAiSettings(
  input: AiSettingsInput,
): Promise<AiSettings> {
  const parsed = aiSettingsInputSchema.parse(input),
    current = await readStoredSettings();
  const baseUrl = normalizeEndpoint(parsed.baseUrl);
  const next: StoredSettings = {
    baseUrl,
    model: parsed.model,
    protocol: parsed.protocol ?? protocol({ ...current, baseUrl }),
    learnMemory: parsed.learnMemory ?? current.learnMemory ?? true,
    enabled: parsed.enabled ?? current.enabled,
    credentialMode: parsed.credentialMode ?? current.credentialMode,
    encryptedApiKey:
      parsed.clearApiKey ||
      new URL(current.baseUrl).origin !== new URL(baseUrl).origin
        ? undefined
        : current.encryptedApiKey,
  };
  if (parsed.apiKey?.trim())
    next.encryptedApiKey = encryptKey(parsed.apiKey.trim());
  if (next.credentialMode === "environment" && !environmentKeyName(baseUrl))
    throw new Error("这个服务地址不支持环境变量密钥，请手动填写。");
  await writeJsonAtomic(settingsPath(), next);
  cancelApiRequests("chat");
  cancelApiRequests("voice");
  cancelApiRequests("embedding");
  return getAiSettings();
}
function extractOutputText(payload: any): string {
  if (typeof payload?.choices?.[0]?.message?.content === "string")
    return payload.choices[0].message.content;
  if (typeof payload?.output_text === "string") return payload.output_text;
  return (payload?.output ?? [])
    .filter((value: any) => value.type === "message")
    .flatMap((value: any) => value.content ?? [])
    .filter(
      (value: any) =>
        value.type === "output_text" && typeof value.text === "string",
    )
    .map((value: any) => value.text)
    .join("\n");
}
export async function completeAiText(
  instructions: string,
  input: string,
  json = false,
  options: { trigger?: "feature" | "test"; maxTokens?: number; signal?: AbortSignal } = {},
): Promise<AiChatResult> {
  try {
    const settings = await aiCredentials();
    if (!settings.enabled) return { ok: false, error: "对话服务已停用。" };
    if (!settings.key && settings.credentialMode !== "none" && !isLocalApi(settings.baseUrl))
      return { ok: false, error: "当前密钥来源没有可用密钥，请在 API 管理中配置。" };
    const chat = settings.protocol === "chat";
    const body = chat
      ? {
          model: settings.model,
          messages: [
            { role: "system", content: instructions },
            { role: "user", content: input },
          ],
          stream: false,
          max_tokens: options.maxTokens ?? 4096,
          ...(json ? { response_format: { type: "json_object" } } : {}),
          ...(new URL(settings.baseUrl).hostname === "api.deepseek.com"
            ? { thinking: { type: "disabled" } }
            : {}),
        }
      : {
          model: settings.model,
          instructions,
          input,
          store: false,
          max_output_tokens: options.maxTokens ?? 4096,
          ...(json ? { text: { format: { type: "json_object" } } } : {}),
        };
    const response = await requestApi(
      `${settings.baseUrl}/${chat ? "chat/completions" : "responses"}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(settings.key ? { Authorization: `Bearer ${settings.key}` } : {}),
        },
        body: JSON.stringify(body),
        signal: options.signal,
      },
      { service: "chat", credentialSource: settings.credentialMode, enabled: settings.enabled, timeoutMs: 90_000, trigger: options.trigger },
    );
    const payload = response.payload;
    if (!response.ok)
      return { ok: false, error: `模型请求失败（HTTP ${response.status}）` };
    const text = extractOutputText(payload);
    return text
      ? { ok: true, text }
      : { ok: false, error: "模型返回了空响应。" };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "模型连接失败。",
    };
  }
}
