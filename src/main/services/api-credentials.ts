import { type CredentialMode, environmentKeyName, selectApiKey } from "../../shared/api-management";
import { aiCredentials } from "./ai";
import { decryptKey } from "./settings-store";
interface CredentialConfig {
  baseUrl: string;
  credentialMode?: CredentialMode;
  useAiKey: boolean;
  encryptedApiKey?: string;
}
export function serviceCredentialMode(settings: CredentialConfig): CredentialMode {
  return settings.credentialMode ?? (settings.useAiKey ? "shared" : "stored");
}
export async function serviceCredentials(settings: CredentialConfig) {
  const mode = serviceCredentialMode(settings);
  if (mode === "shared") {
    const ai = await aiCredentials();
    if (new URL(settings.baseUrl).origin !== new URL(ai.baseUrl).origin)
      throw new Error("共用密钥时，两个服务地址必须属于同一站点。");
    return { key: ai.key, sharedSource: ai.credentialMode, environmentVariable: ai.credentialMode === "environment" ? environmentKeyName(ai.baseUrl) : undefined };
  }
  return {
    key: selectApiKey(mode, settings.baseUrl, () => decryptKey(settings.encryptedApiKey), name => process.env[name]),
    environmentVariable: mode === "environment" ? environmentKeyName(settings.baseUrl) : undefined,
  };
}
export async function credentialStatus(settings: CredentialConfig) {
  try {
    const { key, ...metadata } = await serviceCredentials(settings);
    return { ...metadata, apiKeyConfigured: !!key, ...(serviceCredentialMode(settings) === "stored" && settings.encryptedApiKey && !key ? { credentialError: "已保存的密钥无法解密，请重新填写。" } : {}) };
  }
  catch (error) {
    return { apiKeyConfigured: false, credentialError: error instanceof Error ? error.message : "密钥不可用，请重新保存。" };
  }
}
