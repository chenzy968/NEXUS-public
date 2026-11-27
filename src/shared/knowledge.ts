import { z } from "zod";
import { credentialModeSchema, type CredentialStatus } from "./api-management.ts";
import type { NoteDocument } from "./domain.ts";

export const knowledgeMetaSchema = z.object({
  importance: z.number().min(0).max(1).default(0.5),
  mentionCount: z.number().int().min(0).max(1_000_000).default(0),
  retrievalCount: z.number().int().min(0).default(0),
  lastMentionedAt: z.string().optional(),
  personal: z.boolean().default(false),
  mentions: z
    .array(z.object({ at: z.string(), text: z.string().max(500) }))
    .max(20)
    .default([]),
});
export type KnowledgeMeta = z.infer<typeof knowledgeMetaSchema>;
export interface KnowledgeNode extends KnowledgeMeta {
  id: string;
  title: string;
  path: string;
  excerpt: string;
  references: number;
  backlinks: number;
  outgoing: number;
  recordedAt?: string;
}
export interface KnowledgeLink {
  source: string;
  target: string;
  count: number;
}
export interface KnowledgeGraph {
  nodes: KnowledgeNode[];
  links: KnowledgeLink[];
  mode: "local-vector" | "embedding";
  indexedAt: string;
}
export const knowledgeUpdateSchema = z
  .object({
    id: z.string().min(1).max(500),
    importance: z.number().min(0).max(1).optional(),
    personal: z.boolean().optional(),
    resetMentions: z.boolean().optional(),
  })
  .strict();
export const embeddingSettingsInputSchema = z
  .object({
    baseUrl: z.string().url().or(z.literal("")),
    model: z.string().max(120),
    useAiKey: z.boolean(),
    enabled: z.boolean().optional(),
    credentialMode: credentialModeSchema.optional(),
    apiKey: z.string().max(4096).optional(),
    clearApiKey: z.boolean().optional(),
  })
  .strict();
export type EmbeddingSettingsInput = z.infer<
  typeof embeddingSettingsInputSchema
>;
export type EmbeddingSettings = Omit<
  EmbeddingSettingsInput,
  "apiKey" | "clearApiKey"
> & CredentialStatus & { apiKeyConfigured: boolean };
const normalPath = (text: string) =>
  text
    .replaceAll("\\", "/")
    .replace(/\.md$/i, "")
    .normalize("NFC")
    .toLocaleLowerCase();
const cleanBody = (text: string) =>
  text.replace(/```[^]*?```|~~~[^]*?~~~/g, " ").replace(/`[^`]*`/g, " ");
export function buildKnowledgeGraph(
  documents: NoteDocument[],
  metadata: Record<string, KnowledgeMeta> = {},
): KnowledgeGraph {
  const paths = new Map(
    documents.map((note) => [normalPath(note.relativePath), note.id]),
  );
  const names = new Map<string, Set<string>>();
  for (const note of documents)
    for (const name of [
      normalPath(note.relativePath).split("/").pop()!,
      normalPath(note.title),
    ]) {
      const ids = names.get(name) ?? new Set<string>();
      ids.add(note.id);
      names.set(name, ids);
    }
  const counts = new Map<string, KnowledgeLink>();
  for (const note of documents) {
    const body = cleanBody(note.content);
    const targets = [...body.matchAll(/!?\[\[([^\]\n]+)\]\]/g)].map(
      (match) => ({
        value: match[1].split("|")[0].split("#")[0].trim(),
        relative: false,
      }),
    );
    for (const match of body.matchAll(/(?<!!)\[[^\]\n]*\]\(([^)\n]+)\)/g))
      if (!/^(?:[a-z]+:|#)/i.test(match[1]))
        targets.push({
          value: match[1].replace(/^<|>$/g, "").split("#")[0],
          relative: true,
        });
    for (const target of targets) {
      let value: string;
      try {
        value = decodeURIComponent(target.value);
      } catch {
        continue;
      }
      if (!value) continue;
      let path = normalPath(value);
      if (target.relative) {
        const parts = normalPath(note.relativePath).split("/").slice(0, -1);
        for (const part of path.split("/")) {
          if (part === "..") parts.pop();
          else if (part && part !== ".") parts.push(part);
        }
        path = parts.join("/");
      }
      const basenameIds = names.get(path);
      const localPath = [
        ...normalPath(note.relativePath).split("/").slice(0, -1),
        path,
      ].join("/");
      const id =
        (!target.relative ? paths.get(localPath) : undefined) ??
        paths.get(path) ??
        (basenameIds?.size === 1 ? [...basenameIds][0] : undefined);
      if (!id || id === note.id) continue;
      const key = JSON.stringify([note.id, id]),
        link = counts.get(key) ?? { source: note.id, target: id, count: 0 };
      link.count++;
      counts.set(key, link);
    }
  }
  const links = [...counts.values()];
  const stats = new Map(
    documents.map((note) => [
      note.id,
      { references: 0, backlinks: 0, outgoing: 0 },
    ]),
  );
  for (const link of links) {
    const target = stats.get(link.target)!,
      source = stats.get(link.source)!;
    target.references += link.count;
    target.backlinks++;
    source.outgoing++;
  }
  const nodes = documents.map((note) => ({
    ...knowledgeMetaSchema.parse(metadata[note.id] ?? {}),
    id: note.id,
    title: note.title,
    path: note.relativePath,
    excerpt: note.excerpt,
    recordedAt: note.updatedAt,
    ...stats.get(note.id)!,
  }));
  return {
    nodes,
    links,
    mode: "local-vector",
    indexedAt: new Date().toISOString(),
  };
}
export function textTerms(text: string): string[] {
  const input = cleanBody(text).toLocaleLowerCase();
  const words = input.match(/[a-z0-9_-]{2,}|[\u3400-\u9fff]+/g) ?? [];
  return words.flatMap((word) =>
    /[\u3400-\u9fff]/.test(word)
      ? word.length === 1
        ? [word]
        : Array.from({ length: word.length - 1 }, (_, i) =>
            word.slice(i, i + 2),
          )
      : [word],
  );
}
export function cosine(left: number[], right: number[]): number {
  if (left.length !== right.length || !left.length) return 0;
  let dot = 0,
    a = 0,
    b = 0;
  for (let i = 0; i < left.length; i++) {
    dot += left[i] * right[i];
    a += left[i] ** 2;
    b += right[i] ** 2;
  }
  return a && b ? dot / Math.sqrt(a * b) : 0;
}
/** TF-IDF vectors provide a local fallback; dense semantic vectors are an optional adapter. */
export function localVectorSimilarities(
  documents: NoteDocument[],
  query: string,
): Map<string, number> {
  const terms = documents.map((note) =>
    textTerms(`${note.title} ${note.title} ${note.content.slice(0, 18000)}`),
  );
  const df = new Map<string, number>();
  for (const doc of terms)
    for (const term of new Set(doc)) df.set(term, (df.get(term) ?? 0) + 1);
  const vector = (tokens: string[]) => {
    const counts = new Map<string, number>();
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    return new Map(
      [...counts].map(([word, count]) => [
        word,
        (1 + Math.log(count)) *
          (1 + Math.log((documents.length + 1) / ((df.get(word) ?? 0) + 1))),
      ]),
    );
  };
  const q = vector(textTerms(query));
  const qnorm = Math.sqrt([...q.values()].reduce((a, b) => a + b * b, 0));
  return new Map(
    documents.map((note, i) => {
      const v = vector(terms[i]);
      let dot = 0,
        norm = 0;
      for (const [term, weight] of v) {
        dot += weight * (q.get(term) ?? 0);
        norm += weight * weight;
      }
      return [note.id, qnorm && norm ? dot / (qnorm * Math.sqrt(norm)) : 0];
    }),
  );
}
export interface KnowledgeHit {
  id: string;
  title: string;
  score: number;
  hops: number;
}
export function rankKnowledge(
  graph: KnowledgeGraph,
  similarities: Map<string, number>,
  depth: number,
  importance: number,
  limit = 6,
): KnowledgeHit[] {
  const score = (node: KnowledgeNode, similarity: number) =>
    similarity * (0.78 + 0.1 * node.importance) +
    Math.min(0.09, Math.log1p(node.references) * 0.018) +
    Math.min(0.06, Math.log1p(node.mentionCount) * 0.012);
  const ranked = graph.nodes
    .map((node) => ({ node, similarity: similarities.get(node.id) ?? 0 }))
    .filter((entry) => entry.similarity > 0.015)
    .sort((a, b) => score(b.node, b.similarity) - score(a.node, a.similarity));
  const results = new Map<string, KnowledgeHit>();
  for (const { node, similarity } of ranked.slice(0, 3))
    results.set(node.id, {
      id: node.id,
      title: node.title,
      score: score(node, similarity),
      hops: 0,
    });
  const radius = Math.min(
    2,
    Math.max(0, Math.floor(depth)),
    importance < 0.25 ? 0 : 2,
  );
  for (let hop = 1; hop <= radius; hop++) {
    const frontier = [...results.values()].filter(
      (hit) => hit.hops === hop - 1,
    );
    for (const seed of frontier)
      for (const link of graph.links) {
        const id =
          link.source === seed.id
            ? link.target
            : link.target === seed.id
              ? link.source
              : null;
        if (!id || results.has(id)) continue;
        const node = graph.nodes.find((value) => value.id === id)!;
        const similarity = similarities.get(id) ?? 0;
        results.set(id, {
          id,
          title: node.title,
          score: score(node, similarity) + seed.score * 0.35 ** hop,
          hops: hop,
        });
      }
  }
  return [...results.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(10, limit));
}
