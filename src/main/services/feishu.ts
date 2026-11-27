import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { z } from "zod";
import { feishuConnectSchema, feishuGroupSchema, feishuSyncSettingsSchema, type FeishuGroup, type FeishuSnapshot } from "../../shared/feishu";
import { feishuScheduleFromText } from "../../shared/feishu-schedule";
import type { ScheduleEventInput } from "../../shared/domain";
import { importWorkMessageEvents } from "./schedule";
import { decryptKey, encryptKey, writeJsonAtomic } from "./settings-store";

const trackedGroupSchema = feishuGroupSchema.extend({
  cursor: z.number().int().nonnegative(),
  end: z.number().int().nonnegative().optional(),
  pageToken: z.string().max(8000).optional(),
});
const stateSchema = z.object({
  appId: z.string(),
  encryptedSecret: z.string().optional(),
  enabled: z.boolean(),
  groups: z.array(trackedGroupSchema).max(20),
  lastSyncAt: z.string().datetime().nullable(),
  lastAdded: z.number().nonnegative(),
});
type State = z.infer<typeof stateSchema>;
type TrackedGroup = z.infer<typeof trackedGroupSchema>;
const blank: State = { appId: "", enabled: false, groups: [], lastSyncAt: null, lastAdded: 0 };
const pageSchema = z.object({ has_more: z.boolean().default(false), page_token: z.string().max(8000).optional() });
const chatListSchema = pageSchema.extend({ items: z.array(z.object({ chat_id: z.string(), name: z.string() })).default([]) });
const messageSchema = z.object({
  message_id: z.string().regex(/^om_[a-zA-Z0-9_-]{1,150}$/),
  chat_id: z.string(),
  msg_type: z.string(),
  create_time: z.coerce.number().int().nonnegative(),
  deleted: z.boolean().optional(),
  updated: z.boolean().optional(),
  body: z.object({ content: z.string() }).optional(),
});
const messagesSchema = pageSchema.extend({ items: z.array(z.unknown()).default([]) });
const envelope = z.object({ code: z.number(), data: z.unknown().optional() });
const credentialSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() });
const POLL_MS = 60_000;
const ERROR_RETRY_MS = 5 * POLL_MS;
const API_DELAY_MS = 4000;
const apiBase = "https://open.feishu.cn/open-apis/";
let discovered: FeishuGroup[] = [];
let problem = "";
let retryAt = 0;
let working: Promise<FeishuSnapshot> | null = null;
let controller: AbortController | undefined;
let token: { value: string; expiresAt: number; appId: string } | undefined;
let changes: () => void = () => undefined;
let serial = Promise.resolve();

function exclusive<T>(run: () => Promise<T>): Promise<T> {
  const task = serial.then(run);
  serial = task.then(() => undefined, () => undefined);
  return task;
}

const storagePath = () => join(app.getPath("userData"), "feishu-sync.json");
async function readState(): Promise<State> {
  try { return stateSchema.parse(JSON.parse(await readFile(storagePath(), "utf8"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ...blank };
    throw new Error("无法读取飞书连接配置。");
  }
}

function snapshot(state: State): FeishuSnapshot {
  const known = new Map(state.groups.map(({ id, name }) => [id, { id, name }]));
  for (const group of discovered) known.set(group.id, group);
  return {
    appId: state.appId, connected: !!state.encryptedSecret, enabled: state.enabled,
    groups: [...known.values()], selectedIds: state.groups.map(group => group.id),
    syncing: !!working, error: problem, lastSyncAt: state.lastSyncAt, lastAdded: state.lastAdded,
  };
}

export async function feishuSnapshot() { return snapshot(await readState()); }

async function request(url: URL, options: RequestInit, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(12_000);
  try {
    const response = await fetch(url, { ...options, redirect: "error", signal: signal ? AbortSignal.any([deadline, signal]) : deadline });
    return await response.json() as unknown;
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error("无法连接飞书开放平台，请检查网络。", { cause: error });
  }
}

async function authorize(appId: string, secret: string, signal?: AbortSignal) {
  const raw = await request(new URL("https://accounts.feishu.cn/oauth/v3/token"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: appId, client_secret: secret }),
  }, signal);
  const parsed = credentialSchema.safeParse(raw);
  if (!parsed.success) throw new Error("飞书授权失败，请检查应用凭证和已发布版本。");
  return { value: parsed.data.access_token, expiresAt: Date.now() + parsed.data.expires_in * 1000, appId };
}

class FeishuApiError extends Error {
  constructor(readonly code: number) {
    super(code === 230002 ? "机器人不在该工作群中。" : `飞书请求失败（${code}），请检查机器人权限。`);
  }
}

async function get<S extends z.ZodTypeAny>(path: string, search: Record<string, string>, access: string, schema: S, signal?: AbortSignal): Promise<z.output<S>> {
  const url = new URL(path, apiBase);
  url.search = new URLSearchParams(search).toString();
  const result = envelope.safeParse(await request(url, { headers: { Authorization: `Bearer ${access}` } }, signal));
  if (!result.success) throw new Error("飞书返回的数据格式无效。");
  if (result.data.code !== 0) throw new FeishuApiError(result.data.code);
  const parsed = schema.safeParse(result.data.data);
  if (!parsed.success) throw new Error("飞书返回的数据格式无效。");
  return parsed.data;
}

async function listBotGroups(access: string) {
  const groups = new Map<string, FeishuGroup>();
  let pageToken: string | undefined;
  for (let count = 0; count < 10; count++) {
    const page = await get("im/v1/chats", { page_size: "50", ...(pageToken && { page_token: pageToken }) }, access, chatListSchema);
    for (const value of page.items) {
      const group = feishuGroupSchema.safeParse({ id: value.chat_id, name: value.name });
      if (group.success) groups.set(group.data.id, group.data);
    }
    if (!page.has_more) break;
    if (!page.page_token || page.page_token === pageToken) throw new Error("飞书群列表分页异常，请重试。");
    pageToken = page.page_token;
  }
  return [...groups.values()];
}

export async function connectFeishu(input: unknown) {
  const { appId, secret } = feishuConnectSchema.parse(input);
  controller?.abort();
  return exclusive(async () => {
    const old = await readState();
    const value = secret || (old.appId === appId ? decryptKey(old.encryptedSecret) : null);
    if (!value) throw new Error("请输入飞书应用的 App Secret。");
    const credential = await authorize(appId, value);
    const groups = await listBotGroups(credential.value);
    const next = old.appId === appId ? { ...old } : { ...blank, appId };
    next.encryptedSecret = secret || !next.encryptedSecret ? encryptKey(value) : next.encryptedSecret;
    await writeJsonAtomic(storagePath(), next);
    discovered = groups;
    token = credential;
    problem = "";
    retryAt = 0;
    return snapshot(next);
  });
}

export async function saveFeishuSync(input: unknown) {
  const { enabled, groupIds } = feishuSyncSettingsSchema.parse(input);
  controller?.abort();
  return exclusive(async () => {
    const state = await readState();
    if (!state.encryptedSecret) throw new Error("请先连接飞书机器人。");
    const previous = new Map(state.groups.map(group => [group.id, group]));
    const groups = [...new Set(groupIds)].map(id => {
      const group = discovered.find(candidate => candidate.id === id);
      const tracked = previous.get(id);
      if (!tracked && !group) throw new Error("请从机器人已加入的工作群中选择。");
      return tracked ?? { ...group!, cursor: Date.now() };
    });
    if (enabled && !groups.length) throw new Error("请选择要同步的工作群。");
    const next = { ...state, enabled, groups };
    await writeJsonAtomic(storagePath(), next);
    problem = "";
    retryAt = 0;
    return snapshot(next);
  });
}

function plaintext(type: string, content: string): string {
  if (content.length > 40_000 || !["text", "post"].includes(type)) return "";
  try {
    const value = JSON.parse(content);
    if (type === "text") return typeof value?.text === "string" ? value.text : "";
    const post = value?.zh_cn ?? value?.en_us ?? value;
    const lines = Array.isArray(post?.content) ? post.content : [];
    return [typeof post?.title === "string" ? post.title : "", ...lines.map((line: unknown) => Array.isArray(line)
      ? line.map(part => part?.tag === "text" && typeof part.text === "string" ? part.text : "").join("") : "")].join("\n").trim();
  } catch { return ""; }
}

function eventId(chatId: string, messageId: string) {
  const hex = createHash("sha256").update(`nexus.feishu\0${chatId}\0${messageId}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function syncGroup(state: State, group: TrackedGroup, access: string, signal: AbortSignal, onAdded: (count: number) => void) {
  const end = group.end ?? Math.min(Math.floor((Date.now() - API_DELAY_MS) / 1000) * 1000, Math.ceil(group.cursor / 1000) * 1000 + 86_400_000);
  if (group.cursor >= end) return;
  for (let count = 0; count < 4; count++) {
    const query = { container_id_type: "chat", container_id: group.id, page_size: "50", sort_type: "ByCreateTimeAsc",
      start_time: String(Math.max(0, Math.floor(group.cursor / 1000) - 1)), end_time: String(Math.floor(end / 1000)),
      ...(group.pageToken && { page_token: group.pageToken }) };
    let page;
    try { page = await get("im/v1/messages", query, access, messagesSchema, signal); }
    catch (error) {
      if (!(error instanceof FeishuApiError) || error.code !== 230001 || !group.pageToken) throw error;
      delete group.pageToken;
      await writeJsonAtomic(storagePath(), state);
      continue;
    }
    if (page.has_more && (!page.page_token || page.page_token === group.pageToken)) throw new Error("飞书消息分页异常，请重试。");
    const events: ScheduleEventInput[] = [];
    const now = Date.now();
    for (const item of page.items) {
      const row = messageSchema.safeParse(item);
      if (!row.success) continue;
      const msg = row.data;
      if (msg.deleted || msg.updated || msg.chat_id !== group.id || msg.create_time < group.cursor || msg.create_time >= end) continue;
      const event = feishuScheduleFromText(plaintext(msg.msg_type, msg.body?.content ?? ""), msg.create_time, now);
      if (event) events.push({ ...event, id: eventId(group.id, msg.message_id),
        notes: [`来自飞书 · ${group.name.replace(/\s+/g, " ")}`, `消息 ID ${msg.message_id}`, event.notes].filter(Boolean).join("\n") });
    }
    signal.throwIfAborted();
    if (events.length) onAdded(await importWorkMessageEvents(events));
    if (page.has_more) { group.end = end; group.pageToken = page.page_token; }
    else { group.cursor = end; delete group.end; delete group.pageToken; }
    await writeJsonAtomic(storagePath(), state);
    if (!page.has_more) break;
  }
}

export function syncFeishu(manual = false): Promise<FeishuSnapshot> {
  if (working) return working;
  working = exclusive(async () => {
    const state = await readState();
    if ((!manual && (!state.enabled || Date.now() < retryAt)) || !state.groups.length) return snapshot(state);
    controller = new AbortController();
    const signal = controller.signal;
    let added = 0;
    try {
      if (!token || token.appId !== state.appId || token.expiresAt < Date.now() + POLL_MS) {
        const secret = decryptKey(state.encryptedSecret);
        if (!secret) throw new Error("无法读取飞书密钥，请重新连接机器人。");
        token = await authorize(state.appId, secret, signal);
      }
      const errors: string[] = [];
      for (const group of state.groups) {
        signal.throwIfAborted();
        try { await syncGroup(state, group, token.value, signal, count => { added += count; }); }
        catch (error) { if (signal.aborted) break; errors.push(`${group.name} · ${error instanceof Error ? error.message : "同步失败"}`); }
      }
      if (!signal.aborted) {
        problem = errors[0] ?? "";
        retryAt = errors.length ? Date.now() + ERROR_RETRY_MS : 0;
        state.lastSyncAt = new Date().toISOString();
        state.lastAdded = added;
        await writeJsonAtomic(storagePath(), state);
      }
    } catch (error) {
      if (!signal.aborted) {
        problem = error instanceof Error ? error.message : "飞书同步失败";
        retryAt = Date.now() + ERROR_RETRY_MS;
      }
    } finally {
      if (added) changes();
      controller = undefined;
    }
    return snapshot(state);
  }).then(value => ({ ...value, syncing: false })).finally(() => { working = null; });
  return working;
}

export function startFeishuSync(onScheduleChange: () => void) {
  changes = onScheduleChange;
  const check = () => void syncFeishu().catch(() => { problem = "无法读取飞书连接配置。"; });
  const timer = setInterval(check, POLL_MS);
  timer.unref();
  check();
  return () => { clearInterval(timer); controller?.abort(); };
}
