import { z } from "zod";
import { credentialModeSchema, type CredentialStatus } from "./api-management.ts";
export const voiceSettingsInputSchema = z
  .object({
    provider: z.enum(["deepseek", "openai", "whisper", "aliyun", "openless"]),
    baseUrl: z.string().url(),
    model: z.string().max(120),
    apiKey: z.string().max(4096).optional(),
    clearApiKey: z.boolean().optional(),
    useAiKey: z.boolean(),
    enabled: z.boolean().optional(),
    credentialMode: credentialModeSchema.optional(),
  })
  .strict();
export type VoiceSettingsInput = z.infer<typeof voiceSettingsInputSchema>;
export type VoiceSettings = Omit<
  VoiceSettingsInput,
  "apiKey" | "clearApiKey"
> & CredentialStatus & { apiKeyConfigured: boolean };
export const voiceInputSchema = z
  .object({
    audio: z
      .instanceof(Uint8Array)
      .refine(
        (value) =>
          value.byteLength >= 44 && value.byteLength <= 8 * 1024 * 1024,
        "录音应在 8 MB 以内",
      ),
  })
  .strict();

/** PCM16 mono WAV; shared by the recorder and native validation tests. */
export function encodeWav(
  samples: Float32Array,
  sampleRate = 16000,
): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2),
    view = new DataView(bytes.buffer);
  const put = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++)
      view.setUint8(offset + i, value.charCodeAt(i));
  };
  put(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  put(8, "WAVE");
  put(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  put(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, value * (value < 0 ? 32768 : 32767), true);
  }
  return bytes;
}
export function validateRecording(bytes: Uint8Array): void {
  voiceInputSchema.parse({ audio: bytes });
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const name = (start: number, length: number) =>
    String.fromCharCode(...bytes.slice(start, start + length));
  const rate = view.getUint32(24, true);
  if (
    name(0, 4) !== "RIFF" ||
    name(8, 4) !== "WAVE" ||
    name(12, 4) !== "fmt " ||
    name(36, 4) !== "data" ||
    view.getUint16(20, true) !== 1 ||
    view.getUint16(22, true) !== 1 ||
    view.getUint16(34, true) !== 16 ||
    rate !== 16000 ||
    view.getUint32(40, true) !== bytes.length - 44
  )
    throw new Error("录音格式无效，请重新录制。");
  if ((bytes.length - 44) / 2 / rate > 120)
    throw new Error("每次录音最长 2 分钟。");
}
