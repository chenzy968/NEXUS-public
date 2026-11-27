import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { z } from "zod";
import { apiPolicySchema, apiRequestEntrySchema, type ApiPolicy, type ApiRequestEntry, type ApiService, type CredentialMode } from "../../shared/api-management";
import { writeJsonAtomic } from "./settings-store";
const policyPath = () => join(app.getPath("userData"), "api-management.json");
const auditPath = () => join(app.getPath("userData"), "api-request-log.json");
const active = new Map<string, {
  service: ApiService;
  abort: AbortController;
}>();
let auditChain = Promise.resolve();
let policyChain = Promise.resolve();
let policyRevision = 0;

export async function getApiPolicy(): Promise<ApiPolicy> {
  try {
    return apiPolicySchema.parse(JSON.parse(await readFile(policyPath(), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      throw new Error("API 调用设置无法读取，请重新保存。");
    return { requestsEnabled: true };
  }
}

export function cancelApiRequests(service?: ApiService): void {
  for (const request of active.values()) {
    if (!service || request.service === service) request.abort.abort();
  }
}

export function activeApiRequests(): number {
  return active.size;
}

export async function saveApiPolicy(input: unknown): Promise<ApiPolicy> {
  const value = apiPolicySchema.parse(input);
  policyRevision++;
  const job = policyChain.then(async () => {
    await writeJsonAtomic(policyPath(), value);
    if (!value.requestsEnabled) cancelApiRequests();
    return value;
  });
  policyChain = job.then(() => undefined, () => undefined);
  return job;
}

async function readAudit(): Promise<ApiRequestEntry[]> {
  try {
    return z.array(apiRequestEntrySchema).parse(JSON.parse(await readFile(auditPath(), "utf8"))).slice(0, 80);
  } catch {
    return [];
  }
}

export async function listApiRequests(): Promise<ApiRequestEntry[]> {
  await auditChain;
  return readAudit();
}

function record(entry: ApiRequestEntry): Promise<void> {
  const job = auditChain.then(async () => {
    const entries = await readAudit();
    await writeJsonAtomic(auditPath(), [entry, ...entries].slice(0, 80));
  });
  // A diagnostics write failure must not repeat a successful paid request.
  auditChain = job.catch(() => undefined);
  return job.catch(() => undefined);
}

export async function clearApiRequests(): Promise<void> {
  const job = auditChain.then(() => writeJsonAtomic(auditPath(), []));
  auditChain = job.catch(() => undefined);
  return job;
}
export interface ManagedApiOptions {
  service: ApiService;
  credentialSource: CredentialMode;
  enabled?: boolean;
  trigger?: "feature" | "test";
  timeoutMs: number;
  maxBytes?: number;
  responseType?: "json" | "text";
}
export async function requestApi(url: string | URL, init: RequestInit, options: ManagedApiOptions): Promise<{
  ok: boolean;
  status: number;
  payload: any;
  text: string;
  contentType: string;
}> {
  // A pause saved while a disk read is in flight must also block that request.
  let policy: ApiPolicy;
  while (true) {
    const revision = policyRevision;
    await policyChain;
    policy = await getApiPolicy();
    if (revision === policyRevision)
      break;
  }
  if (!policy.requestsEnabled)
    throw new Error("API 调用已暂停，请在 API 管理中开启。");
  if (options.enabled === false)
    throw new Error("这个 API 服务已停用。");
  const id = randomUUID(), abort = new AbortController(), started = Date.now();
  let status: number | undefined, outcome: ApiRequestEntry["outcome"] = "failed";
  active.set(id, { service: options.service, abort });
  try {
    const response = await fetch(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(options.timeoutMs), ...(init.signal ? [init.signal] : [])])
    });
    status = response.status;
    const maximum = options.maxBytes ?? 8 * 1024 * 1024, declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maximum)
      throw new Error("API 响应过大。");
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    if (reader) {
      while (true) {
        const part = await reader.read();
        if (part.done)
          break;
        total += part.value.byteLength;
        if (total > maximum) {
          await reader.cancel();
          throw new Error("API 响应过大。");
        }
        chunks.push(part.value);
      }
    }
    const text = Buffer.concat(chunks).toString("utf8");
    let payload: unknown = null;
    if (options.responseType !== "text" && response.ok) {
      try {
        payload = JSON.parse(text);
      }
      catch {
        throw new Error("API 返回了非 JSON 数据，请检查接口类型。");
      }
    }
    outcome = response.ok ? "success" : "failed";
    return { ok: response.ok, status: response.status, payload, text: response.ok ? text : "", contentType: response.headers.get("content-type") ?? "" };
  }
  catch (error) {
    if (abort.signal.aborted) {
      outcome = "cancelled";
      throw new Error("API 请求已取消。");
    }
    if (error instanceof Error && ["API 响应过大。", "API 返回了非 JSON 数据，请检查接口类型。"].includes(error.message))
      throw error;
    throw new Error("API 连接失败或超时，请检查地址与网络。");
  }
  finally {
    abort.abort();
    active.delete(id);
    await record({
      id,
      service: options.service,
      origin: new URL(url).origin,
      at: new Date(started).toISOString(),
      durationMs: Date.now() - started,
      ...(status !== undefined ? { status } : {}),
      outcome,
      trigger: options.trigger ?? "feature",
      credentialSource: options.credentialSource
    });
  }
}
