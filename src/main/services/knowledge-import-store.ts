import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { z } from "zod";
import { importedSourceSchema, understandingSchema, understandingDocument } from "../../shared/knowledge-import";
import { knowledgeMetaSchema } from "../../shared/knowledge";
import type { NoteDocument } from "../../shared/domain";
import { writeJsonAtomic } from "./settings-store";

const schema = z.object({ version: z.literal(1), revision: z.number().int().nonnegative(), entries: z.array(understandingSchema).max(3000), sources: z.array(importedSourceSchema).max(5000), meta: z.record(knowledgeMetaSchema) }).strict();
export type ImportedStore = z.infer<typeof schema>;
const path = () => join(app.getPath("userData"), "personal-understanding.json");
let chain = Promise.resolve();
async function readRaw(): Promise<ImportedStore> {
  try { return schema.parse(JSON.parse(await readFile(path(), "utf8"))); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return {version:1, revision:0, entries:[], sources:[], meta:{}}; throw new Error("个人理解无法读取，原记录已保留。"); }
}
export async function readImportedStore() { await chain; return readRaw(); }
export function mutateImportedStore<T>(operation: (store: ImportedStore) => T | Promise<T>): Promise<T> {
  const job = chain.then(async () => { const store = await readRaw(); const value = await operation(store); await writeJsonAtomic(path(), schema.parse(store)); return value; });
  chain = job.then(() => undefined, () => undefined); return job;
}
export function importedDocuments(store: ImportedStore): NoteDocument[] {
  const entries = store.entries.map(entry => understandingDocument(entry, store.entries, store.sources));
  const sources = store.sources.map(source => ({ id: `source:${source.id}`, title: source.title, relativePath: `来源/${source.id}.md`, excerpt: "原文来源与引用关系", updatedAt: source.importedAt, frontmatter: "", content: `原文来源，不能单独当作用户特征。\n${store.entries.filter(entry => entry.citations.some(citation => citation.sourceId === source.id)).map(entry => `[[理解/${entry.id.replace("understanding:", "")}|${entry.title}]]`).join("\n")}` }));
  return [...entries, ...sources];
}
export const isImportedId = (id: string) => id.startsWith("understanding:") || id.startsWith("source:");
