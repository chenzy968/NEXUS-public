import assert from "node:assert/strict";
import { test } from "node:test";
import { environmentKeyName, selectApiKey } from "../src/shared/api-management.ts";
import { aiSettingsInputSchema } from "../src/shared/domain.ts";
import { voiceSettingsInputSchema } from "../src/shared/voice.ts";
import { embeddingSettingsInputSchema } from "../src/shared/knowledge.ts";
test("stored and unauthenticated modes never consult environment variables", () => {
  let reads = 0;
  const environment = () => { reads++; return "environment-secret"; };
  assert.equal(selectApiKey("stored", "https://api.deepseek.com", () => "manual-secret", environment), "manual-secret");
  assert.equal(selectApiKey("stored", "https://api.deepseek.com", () => null, environment), null);
  assert.equal(selectApiKey("none", "https://api.deepseek.com", () => { throw Error("must not decrypt"); }, environment), null);
  assert.equal(reads, 0);
});
test("environment use is explicit, provider-specific and never falls back to a stored key", () => {
  const reads: string[] = [];
  const environment = (name: string) => { reads.push(name); return " env-secret "; };
  const stored = () => { throw Error("must not decrypt"); };
  assert.equal(selectApiKey("environment", "https://api.deepseek.com/v1", stored, environment), "env-secret");
  assert.deepEqual(reads, ["DEEPSEEK_API_KEY"]);
  assert.equal(selectApiKey("environment", "https://api.openai.com/v1", stored, () => undefined), null);
  assert.equal(environmentKeyName("https://dashscope.aliyuncs.com/compatible-mode/v1"), "DASHSCOPE_API_KEY");
});
test("a provider-looking hostname, HTTP address or nonstandard port cannot inherit a provider key", () => {
  for (const address of ["https://api.deepseek.com.attacker.test", "https://attacker.test/api.deepseek.com", "http://api.deepseek.com", "https://api.deepseek.com:8443", "http://127.0.0.1:8080"]) {
    assert.equal(environmentKeyName(address), undefined);
    assert.throws(() => selectApiKey("environment", address, () => null, () => { throw Error("must not inspect environment"); }), /不支持环境变量/);
  }
});
test("credentials stay a constrained UI capability; only secondary services can share the chat key", () => {
  const chat = { baseUrl: "https://api.deepseek.com", model: "chat", enabled: false, credentialMode: "stored" };
  assert.equal(aiSettingsInputSchema.safeParse(chat).success, true);
  assert.equal(aiSettingsInputSchema.safeParse({ ...chat, credentialMode: "shared" }).success, false);
  assert.equal(aiSettingsInputSchema.safeParse({ ...chat, environmentVariable: "ARBITRARY_SECRET" }).success, false);
  assert.equal(voiceSettingsInputSchema.safeParse({ baseUrl: chat.baseUrl, model: "", useAiKey: true, provider: "deepseek", credentialMode: "shared" }).success, true);
  assert.equal(embeddingSettingsInputSchema.safeParse({ baseUrl: "", model: "", useAiKey: false, credentialMode: "none" }).success, true);
});
