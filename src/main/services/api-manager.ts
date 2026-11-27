import { z } from "zod";
import { apiPluginUpdateSchema, type ApiManagerSnapshot, type ApiTestResult } from "../../shared/api-management";
import { completeAiText, getAiSettings } from "./ai";
import { getVoiceSettings, testVoiceService } from "./voice";
import { getEmbeddingSettings, testEmbeddingService } from "./knowledge";
import { getForgeConnection, listForgePlugins, saveForgeConnection } from "./forge";
import { activeApiRequests, getApiPolicy, listApiRequests } from "./api-policy";
export async function getApiSnapshot(): Promise<ApiManagerSnapshot> {
  const [policy, chat, voice, embedding, installed, requests] = await Promise.all([
    getApiPolicy(), getAiSettings(), getVoiceSettings(), getEmbeddingSettings(), listForgePlugins(), listApiRequests(),
  ]);
  const plugins = await Promise.all(installed.map(async (plugin) => {
    const connection = await getForgeConnection(plugin.id);
    const endpoint = new URL(connection.baseUrl);
    return { id: plugin.id, name: plugin.name, baseUrl: endpoint.origin + endpoint.pathname, enabled: connection.enabled ?? true, apiKeyConfigured: connection.apiKeyConfigured, authType: connection.authType };
  }));
  return { policy, chat, voice, embedding, plugins, requests, activeRequests: activeApiRequests() };
}
const tests = new Set<string>();
export async function testApiService(input: unknown): Promise<ApiTestResult> {
  const role = z.enum(["chat", "voice", "embedding"]).parse(input);
  if (tests.has(role))
    throw new Error("这个服务正在测试中。");
  tests.add(role);
  const started = Date.now();
  try {
    if (role === "chat") {
      const result = await completeAiText("Reply with OK.", "NEXUS connection test", false, { trigger: "test", maxTokens: 32 });
      if (!result.ok)
        throw new Error(result.error || "对话测试失败。");
    }
    else if (role === "voice")
      await testVoiceService();
    else
      await testEmbeddingService();
    return { ok: true, message: "连接正常", durationMs: Date.now() - started };
  }
  catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "测试失败，请检查配置。", durationMs: Date.now() - started };
  }
  finally {
    tests.delete(role);
  }
}
export async function updatePluginApi(input: unknown): Promise<void> {
  const parsed = apiPluginUpdateSchema.parse(input);
  const { apiKeyConfigured: _, ...connection } = await getForgeConnection(parsed.pluginId);
  await saveForgeConnection(parsed.pluginId, { ...connection, enabled: parsed.enabled ?? connection.enabled, clearApiKey: parsed.clearApiKey });
}
