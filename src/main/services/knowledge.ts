import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { importedDocuments, isImportedId, mutateImportedStore, readImportedStore } from "./knowledge-import-store";
import { mutateAiRecords, readAiRecords, upsertAiRecord } from "./knowledge-records";
import { isKnowledgeRecordId } from "../../shared/knowledge-records";
import { z } from "zod";
import {
  buildKnowledgeGraph,
  cosine,
  embeddingSettingsInputSchema,
  knowledgeMetaSchema,
  knowledgeUpdateSchema,
  localVectorSimilarities,
  rankKnowledge,
  type EmbeddingSettings,
  type EmbeddingSettingsInput,
  type KnowledgeMeta,
} from "../../shared/knowledge";
import {
  appendNote,
  getNotesSource,
  listNoteDocuments,
  readNote,
  saveNote,
} from "./notes";
import { credentialStatus, serviceCredentialMode, serviceCredentials } from "./api-credentials";
import { environmentKeyName, isLocalApi } from "../../shared/api-management";
import { cancelApiRequests, getApiPolicy, requestApi } from "./api-policy";
import {
  encryptKey,
  normalizeEndpoint,
  writeJsonAtomic,
} from "./settings-store";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
async function metaPath() {
  return join(
    app.getPath("userData"),
    `knowledge-${hash((await getNotesSource()).directory).slice(0, 20)}.json`,
  );
}
async function noteMetadata(): Promise<Record<string, KnowledgeMeta>> {
  try {
    return z
      .record(knowledgeMetaSchema)
      .parse(JSON.parse(await readFile(await metaPath(), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error("知识网统计无法读取，原文件已保留。");
  }
}
async function metadata(): Promise<Record<string, KnowledgeMeta>> {
  return { ...await noteMetadata(), ...(await readImportedStore()).meta, ...(await readAiRecords()).meta };
}
async function allKnowledgeDocuments() { return [...(await readAiRecords()).records.map(record=>record.note), ...importedDocuments(await readImportedStore())]; }
export async function routineMemories() {
  const [ai, imported] = await Promise.all([readAiRecords(), readImportedStore()]);
  return [
    ...ai.records.map(({ note }) => ({ title: note.title, content: note.content.split(/\n\n(?:> 原话依据|<!-- nexus-sync-source)/)[0], at: note.updatedAt })),
    ...imported.entries.filter(entry => entry.basis === "explicit").map(entry => ({ title: entry.title, content: entry.understanding, at: entry.updatedAt })),
  ];
}
export async function conversationKnowledgeTopics(text: string) {
  const docs = await allKnowledgeDocuments();
  const scores = localVectorSimilarities(docs, text);
  return docs.filter(note => (scores.get(note.id) ?? 0) > 0 || text.includes(note.title))
    .sort((a, b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0))
    .slice(0, 18).map(note => ({ id: note.id, title: note.title, excerpt: note.excerpt.slice(0, 100) }));
}
let metaChain = Promise.resolve();
function mutateMeta<T>(
  operation: (data: Record<string, KnowledgeMeta>) => T | Promise<T>,
): Promise<T> {
  const result = metaChain.then(async () => {
    const path = await metaPath(),
      data = await metadata();
    const value = await operation(data);
    await writeJsonAtomic(path, Object.fromEntries(Object.entries(data).filter(([id]) => !isImportedId(id) && !isKnowledgeRecordId(id))));
    await mutateImportedStore(store => {
      const valid = new Set([...store.entries.map(entry => entry.id),...store.sources.map(source => `source:${source.id}`)]);
      for (const [id, value] of Object.entries(data)) if (isImportedId(id) && valid.has(id)) store.meta[id] = value;
    });
    await mutateAiRecords(store => { for(const record of store.records) if(data[record.note.id])store.meta[record.note.id]=data[record.note.id]; });
    return value;
  });
  metaChain = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}
export async function getKnowledgeGraph() {
  await metaChain;
  await listNoteDocuments();
  const [docs, meta] = await Promise.all([allKnowledgeDocuments(), metadata()]);
  const graph = buildKnowledgeGraph(docs, meta);
  const config = await getEmbeddingSettings();
  graph.mode = config.enabled !== false && (await getApiPolicy()).requestsEnabled && config.baseUrl && config.model ? "embedding" : "local-vector";
  return graph;
}
export async function updateKnowledge(input: unknown) {
  const value = knowledgeUpdateSchema.parse(input);
  if (value.id.startsWith("source:") && value.personal) throw new Error("原文来源不能直接标记为个人理解。");
  if (isImportedId(value.id) || isKnowledgeRecordId(value.id) ? !(await allKnowledgeDocuments()).some(note => note.id === value.id) : !(await readNote(value.id))) throw new Error("知识记录已不存在。");
  await mutateMeta((data) => {
    const current = knowledgeMetaSchema.parse(data[value.id] ?? {});
    data[value.id] = {
      ...current,
      ...(value.importance !== undefined
        ? { importance: value.importance }
        : {}),
      ...(value.personal !== undefined ? { personal: value.personal } : {}),
      ...(value.resetMentions
        ? { mentionCount: 0, lastMentionedAt: undefined, mentions: [] }
        : {}),
    };
  });
  return getKnowledgeGraph();
}
export async function markProfileNotesPersonal(
  ids: string[],
  expectedDirectory: string,
): Promise<() => Promise<void>> {
  const previous = new Map<string, KnowledgeMeta | undefined>();
  await mutateMeta(async (data) => {
    if ((await getNotesSource()).directory !== expectedDirectory)
      throw new Error("笔记位置已更换，请重新打开问卷。");
    for (const id of ids) {
      previous.set(id, data[id]);
      data[id] = {
        ...knowledgeMetaSchema.parse(data[id] ?? {}),
        personal: true,
      };
    }
  });
  return () =>
    mutateMeta(async (data) => {
      if ((await getNotesSource()).directory !== expectedDirectory)
        throw new Error("笔记位置已更换，无法恢复个人记忆标记。");
      for (const [id, original] of previous) {
        const current = data[id];
        if (!current) continue;
        if (
          !original &&
          current.mentionCount === 0 &&
          current.retrievalCount === 0 &&
          current.importance === 0.5 &&
          !current.mentions.length
        )
          delete data[id];
        else data[id] = { ...current, personal: original?.personal ?? false };
      }
    });
}
export async function registerMentions(
  text: string,
  explicitIds: string[] = [],
): Promise<void> {
  const docs = [...await listNoteDocuments(), ...await allKnowledgeDocuments()],
    ids = new Set(explicitIds);
  const hits = docs
    .map((note) => ({
      id: note.id,
      count: Math.min(
        20,
        note.title.length >= 2 ? text.split(note.title).length - 1 : 0,
      ),
    }))
    .filter((hit) => hit.count > 0 || ids.has(hit.id));
  if (!hits.length) return;
  await mutateMeta((data) => {
    for (const hit of hits) {
      const current = knowledgeMetaSchema.parse(data[hit.id] ?? {});
      data[hit.id] = {
        ...current,
        mentionCount: Math.min(
          1_000_000,
          current.mentionCount + Math.max(1, hit.count),
        ),
        lastMentionedAt: new Date().toISOString(),
        mentions: [
          {
            at: new Date().toISOString(),
            text: (text || "用户记录").slice(0, 500),
          },
          ...current.mentions,
        ].slice(0, 20),
      };
    }
  });
}
const embeddingPath = () =>
  join(app.getPath("userData"), "embedding-settings.json");
export async function rememberPersonalFact(
  memory: {
    title: string;
    content: string;
    evidence: string;
    existingId?: string;
    relatedIds: string[];
  },
  userText: string,
  turnId?: string,
  sourceLabel = "NEXUS 电脑端对话",
  at?: string,
) {
  if (!userText.includes(memory.evidence))
    throw new Error("个人记忆缺少用户原话，未记录。");
  const userNotes = await listNoteDocuments();
  const source = await getNotesSource();
  const docs=[...userNotes,...await allKnowledgeDocuments()];
  const note = await mutateAiRecords(store => {
    const legacyId = store.legacy.find(item => item.id === memory.existingId && item.directory === source.directory)?.recordId;
    const previous = store.records.find(record => record.origin === "conversation" && record.note.id === (legacyId ?? memory.existingId))
      ?? store.records.find(record => record.origin === "conversation" && record.note.title === memory.title);
    const marker = turnId ? `\n<!-- nexus-turn:${turnId} -->` : "";
    if (marker && previous && [previous.note, ...previous.history].some(entry => entry.content.includes(marker))) return previous.note;
    if (at && previous && Date.parse(previous.note.updatedAt) > Date.parse(at)) return previous.note;
    const current = previous?.note.content.split("\n\n<!-- nexus-sync-source -->\n")[0];
    if (current?.split("\n\n> 原话依据：")[0] === memory.content) return previous!.note;
    const preserved = current?.match(/\[\[[^\]\r\n]+\]\]/g) ?? [];
    const links = docs.filter(item => memory.relatedIds.includes(item.id) && item.id !== previous?.note.id)
      .map(item => `[[${item.relativePath.replaceAll("\\", "/").replace(/\.md$/i, "")}]]`);
    const related = [...new Set([...links, ...preserved])].slice(0, 12);
    const evidence = memory.evidence.replace(/\s*\n\s*/g, " ");
    const entry = `${memory.content}\n\n> 原话依据：${evidence}${marker}${related.length ? `\n\n相关：${related.join(" · ")}` : ""}\n\n<!-- nexus-sync-source -->\n来源：${sourceLabel}\n依据：${evidence}`;
    return upsertAiRecord(store, {
      id: previous?.note.id, key: previous?.key ?? `conversation:${memory.title}`, title: memory.title,
      content: entry, origin: "conversation", personal: true, at,
    });
  });
  return note;
}

const defaults = { baseUrl: "", model: "", useAiKey: false };
const storedSchema = embeddingSettingsInputSchema
  .omit({ apiKey: true, clearApiKey: true })
  .extend({ encryptedApiKey: z.string().optional() });
async function embeddingConfig() {
  try {
    return storedSchema.parse(
      JSON.parse(await readFile(embeddingPath(), "utf8")),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      throw new Error("向量配置损坏，请重新保存。");
    return { ...defaults, encryptedApiKey: undefined, enabled: true, credentialMode: "stored" as const };
  }
}
export async function getEmbeddingSettings(): Promise<EmbeddingSettings> {
  const config = await embeddingConfig();
  return {
    baseUrl: config.baseUrl,
    model: config.model,
    useAiKey: serviceCredentialMode(config) === "shared",
    enabled: config.enabled ?? true,
    credentialMode: serviceCredentialMode(config),
    hasStoredKey: !!config.encryptedApiKey,
    ...(config.baseUrl ? await credentialStatus(config) : { apiKeyConfigured: false }),
  };
}
export async function saveEmbeddingSettings(
  input: EmbeddingSettingsInput,
): Promise<EmbeddingSettings> {
  const parsed = embeddingSettingsInputSchema.parse(input),
    old: z.infer<typeof storedSchema> = await embeddingConfig().catch(() => ({
      ...defaults,
      encryptedApiKey: undefined,
    }));
  const { apiKey, clearApiKey, ...value } = parsed;
  const next = {
    ...value,
    enabled: parsed.enabled ?? old.enabled ?? true,
    credentialMode: parsed.credentialMode ?? (parsed.useAiKey ? "shared" : "stored"),
    baseUrl: parsed.baseUrl ? normalizeEndpoint(parsed.baseUrl) : "",
    encryptedApiKey:
      clearApiKey || (old.baseUrl ? new URL(old.baseUrl).origin : "") !== (parsed.baseUrl ? new URL(parsed.baseUrl).origin : "")
        ? undefined
        : old.encryptedApiKey,
  };
  if (apiKey?.trim()) next.encryptedApiKey = encryptKey(apiKey.trim());
  next.useAiKey = next.credentialMode === "shared";
  if (next.credentialMode === "environment" && (!next.baseUrl || !environmentKeyName(next.baseUrl)))
    throw new Error("这个服务地址不支持环境变量密钥，请手动填写。");
  if (next.baseUrl && next.useAiKey) await serviceCredentials(next);
  await writeJsonAtomic(embeddingPath(), next);
  cancelApiRequests("embedding");
  return getEmbeddingSettings();
}
const vectorSchema = z.array(z.number().finite()).min(1).max(16384);
async function embedTexts(config: z.infer<typeof storedSchema>, texts: string[], test = false): Promise<number[][]> {
  if (!config.baseUrl || !config.model) throw new Error("请先填写向量服务地址和模型。");
  const { key } = await serviceCredentials(config);
  if (!key && serviceCredentialMode(config) !== "none" && !isLocalApi(config.baseUrl))
    throw new Error("当前密钥来源没有可用密钥，请在 API 管理中配置。");
  const response = await requestApi(`${normalizeEndpoint(config.baseUrl)}/embeddings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ model: config.model, input: texts }),
  }, { service: "embedding", credentialSource: serviceCredentialMode(config), enabled: config.enabled, trigger: test ? "test" : "feature", timeoutMs: 90_000 });
  if (!response.ok) throw new Error(`向量服务失败（HTTP ${response.status}）`);
  const result = z.object({ data: z.array(z.object({ index: z.number().int(), embedding: vectorSchema })) }).safeParse(response.payload);
  if (!result.success) throw new Error("向量服务返回的数据格式不正确。");
  const data = result.data.data.sort((a, b) => a.index - b.index);
  if (data.length !== texts.length || data.some((value, index) => value.index !== index) || data.some(value => value.embedding.length !== data[0].embedding.length))
    throw new Error("向量服务返回的数据不完整。");
  return data.map(value => value.embedding);
}
export async function testEmbeddingService(): Promise<void> {
  await embedTexts(await embeddingConfig(), ["NEXUS connection test"], true);
}
let embeddingChain = Promise.resolve();
async function semanticSimilarities(
  docs: Awaited<ReturnType<typeof listNoteDocuments>>,
  query: string,
): Promise<Map<string, number>> {
  const config = await embeddingConfig();
  if (!config.baseUrl || !config.model || config.enabled === false || !(await getApiPolicy()).requestsEnabled)
    return localVectorSimilarities(docs, query);
  const base = normalizeEndpoint(config.baseUrl);
  const cachePath = join(
    app.getPath("userData"),
    `vectors-${hash((await getNotesSource()).directory + base + config.model).slice(0, 20)}.json`,
  );
  let cache: Record<string, { signature: string; vector: number[] }> = {};
  try {
    cache = z
      .record(z.object({ signature: z.string(), vector: vectorSchema }))
      .parse(JSON.parse(await readFile(cachePath, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      console.warn("Rebuilding vector cache");
  }
  const embed = async (texts: string[]) => {
    return embedTexts(config, texts);
  };
  const pending = docs
    .map((note) => ({
      note,
      text: `${note.title}\n${note.content}`.slice(0, 12000),
      signature: hash(`${note.title}\n${note.content}`),
    }))
    .filter((value) => cache[value.note.id]?.signature !== value.signature);
  for (let i = 0; i < pending.length; i += 24) {
    const batch = pending.slice(i, i + 24),
      vectors = await embed(batch.map((value) => value.text));
    for (let j = 0; j < batch.length; j++)
      cache[batch[j].note.id] = {
        signature: batch[j].signature,
        vector: vectors[j],
      };
    await writeJsonAtomic(
      cachePath,
      Object.fromEntries(
        docs
          .filter((note) => cache[note.id])
          .map((note) => [note.id, cache[note.id]]),
      ),
    );
  }
  const [q] = await embed([query.slice(0, 4000)]);
  return new Map(
    docs.map((note) => [note.id, cosine(q, cache[note.id].vector)]),
  );
}
export async function retrieveKnowledge(
  query: string,
  depth: number,
  importance: number,
  trackRetrievals = true,
) {
  const docs = [...await listNoteDocuments(), ...await allKnowledgeDocuments()],
    graph = buildKnowledgeGraph(docs, await metadata());
  if (!docs.length)
    return {
      hits: [],
      documents: [],
      personalIds: [] as string[],
      mode: "local-vector" as const,
    };
  let similarities: Map<string, number>,
    mode: "local-vector" | "embedding" = "local-vector",
    warning: string | undefined;
  const job = embeddingChain.then(() => semanticSimilarities(docs, query));
  embeddingChain = job.then(
    () => undefined,
    () => undefined,
  );
  try {
    similarities = await job;
    const config = await embeddingConfig();
    if (config.enabled !== false && (await getApiPolicy()).requestsEnabled && config.baseUrl && config.model) mode = "embedding";
  } catch {
    similarities = localVectorSimilarities(docs, query);
    warning = "向量服务未连接，本次使用本地词项向量检索。";
  }
  for (const id of similarities.keys()) if (id.startsWith("source:")) similarities.set(id,0);
  const hits = rankKnowledge(graph, similarities, depth, importance);
  if (trackRetrievals && hits.length)
    await mutateMeta((data) => {
      for (const hit of hits) {
        const current = knowledgeMetaSchema.parse(data[hit.id] ?? {});
        data[hit.id] = {
          ...current,
          retrievalCount: current.retrievalCount + 1,
        };
      }
    });
  return {
    hits,
    documents: hits.map((hit) => docs.find((note) => note.id === hit.id)!),
    personalIds: graph.nodes
      .filter((node) => node.personal)
      .map((node) => node.id),
    mode,
    warning,
  };
}
