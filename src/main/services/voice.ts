import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { z } from "zod";
import {
  validateRecording,
  encodeWav,
  voiceSettingsInputSchema,
  type VoiceSettings,
  type VoiceSettingsInput,
} from "../../shared/voice";
import { credentialStatus, serviceCredentialMode, serviceCredentials } from "./api-credentials";
import { environmentKeyName, isLocalApi } from "../../shared/api-management";
import { cancelApiRequests, requestApi } from "./api-policy";
import {
  encryptKey,
  normalizeEndpoint,
  writeJsonAtomic,
} from "./settings-store";

const defaults = {
  provider: "deepseek" as const,
  baseUrl: "https://api.deepseek.com",
  model: "",
  useAiKey: true,
};
const storedSchema = voiceSettingsInputSchema
  .omit({ apiKey: true, clearApiKey: true })
  .extend({ encryptedApiKey: z.string().optional() });
const path = () => join(app.getPath("userData"), "voice-settings.json");
async function readSettings() {
  try {
    return storedSchema.parse(JSON.parse(await readFile(path(), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      throw new Error("语音配置损坏，请重新保存。");
    return defaults as z.infer<typeof storedSchema>;
  }
}
export async function getVoiceSettings(): Promise<VoiceSettings> {
  const settings = await readSettings();
  return {
    provider: settings.provider,
    baseUrl: settings.baseUrl,
    model: settings.model,
    useAiKey: serviceCredentialMode(settings) === "shared",
    enabled: settings.enabled ?? true,
    credentialMode: serviceCredentialMode(settings),
    hasStoredKey: !!settings.encryptedApiKey,
    ...await credentialStatus(settings),
  };
}
export async function saveVoiceSettings(
  input: VoiceSettingsInput,
): Promise<VoiceSettings> {
  const parsed = voiceSettingsInputSchema.parse(input),
    current = await readSettings().catch(
      () => defaults as z.infer<typeof storedSchema>,
    );
  const { apiKey, clearApiKey, ...publicSettings } = parsed;
  const next = {
    ...publicSettings,
    enabled: parsed.enabled ?? current.enabled ?? true,
    credentialMode: parsed.credentialMode ?? (parsed.useAiKey ? "shared" : "stored"),
    baseUrl: normalizeEndpoint(parsed.baseUrl),
    encryptedApiKey:
      clearApiKey ||
      new URL(current.baseUrl).origin !== new URL(parsed.baseUrl).origin
        ? undefined
        : current.encryptedApiKey,
  };
  if (apiKey?.trim()) next.encryptedApiKey = encryptKey(apiKey.trim());
  next.useAiKey = next.credentialMode === "shared";
  if (next.credentialMode === "environment" && !environmentKeyName(next.baseUrl))
    throw new Error("这个服务地址不支持环境变量密钥，请手动填写。");
  if (next.useAiKey && next.provider !== "openless") await serviceCredentials(next);
  await writeJsonAtomic(path(), next);
  cancelApiRequests("voice");
  return getVoiceSettings();
}
export async function transcribeRecording(
  input: unknown,
): Promise<{ text: string }> {
  const audio =
    input instanceof Uint8Array
      ? input
      : ArrayBuffer.isView(input)
        ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
        : null;
  if (!audio) throw new Error("录音数据无效。");
  validateRecording(audio);
  return sendAudio(audio, false);
}
export async function testVoiceService(): Promise<void> {
  await sendAudio(encodeWav(new Float32Array(16000)), true);
}
async function sendAudio(audio: Uint8Array, test: boolean): Promise<{ text: string }> {
  const settings = await readSettings();
  if (settings.enabled === false) throw new Error("语音服务已停用。");
  if (settings.provider === "openless")
    throw new Error("请用 OpenLess 快捷键向输入框写入文字，再发送。");
  const base = normalizeEndpoint(settings.baseUrl),
    { key } = await serviceCredentials(settings);
  if (!key && serviceCredentialMode(settings) !== "none" && !isLocalApi(base)) throw new Error("当前密钥来源没有可用密钥，请在 API 管理中配置。");
  let url: string, body: FormData | string;
  const headers: Record<string, string> = key
    ? { Authorization: `Bearer ${key}` }
    : {};
  if (settings.provider === "aliyun") {
    url = `${base}/chat/completions`;
    headers["Content-Type"] = "application/json";
    body = JSON.stringify({
      model: settings.model || "qwen3-asr-flash",
      messages: [
        {
          role: "user",
          content: [
            {
              type: "input_audio",
              input_audio: {
                data: `data:audio/wav;base64,${Buffer.from(audio).toString("base64")}`,
              },
            },
          ],
        },
      ],
      stream: false,
      asr_options: { language: "zh", enable_itn: true },
    });
  } else {
    url =
      settings.provider === "deepseek"
        ? `${base.replace(/\/v1$/, "")}/v1/tools/asr`
        : settings.provider === "whisper"
          ? `${base}/inference`
          : `${base}/audio/transcriptions`;
    const form = new FormData();
    form.append(
      "file",
      new Blob([new Uint8Array(audio)], { type: "audio/wav" }),
      "recording.wav",
    );
    if (settings.provider !== "deepseek") {
      form.append("response_format", "json");
      form.append("language", "zh");
      if (settings.model) form.append("model", settings.model);
    }
    body = form;
  }
  const response = await requestApi(url, {
    method: "POST",
    headers,
    body,
  }, { service: "voice", credentialSource: serviceCredentialMode(settings), enabled: settings.enabled, trigger: test ? "test" : "feature", timeoutMs: 120_000 });
  if (!response.ok)
    throw new Error(
      `语音识别失败（HTTP ${response.status}），请检查服务地址、模型和密钥。`,
    );
  const payload = response.payload;
  const text =
    typeof payload.text === "string"
      ? payload.text
      : payload?.choices?.[0]?.message?.content;
  if (test && typeof text === "string") return { text: text.trim().slice(0, 8000) };
  if (typeof text !== "string" || !text.trim())
    throw new Error("没有识别出文字，请重试。");
  return { text: text.trim().slice(0, 8000) };
}
