import { z } from "zod";
import type { NoteDocument } from "./domain.ts";

export const interpretationSchema = z.object({
  key: z.string().trim().min(1).max(80), title: z.string().trim().min(1).max(80),
  understanding: z.string().trim().min(12).max(1400),
  category: z.enum(["identity", "preference", "habit", "goal", "value", "experience"]),
  basis: z.enum(["explicit", "inferred"]), confidence: z.enum(["high", "medium", "low"]),
  caution: z.string().max(500), relatedKeys: z.array(z.string().max(80)).max(12),
  evidence: z.array(z.object({ chunkId: z.string().max(100), quote: z.string().min(8).max(500) }).strict()).min(1).max(12),
}).strict();
export type Interpretation = z.infer<typeof interpretationSchema>;
export const modelInterpretationsSchema = z.object({ insights: z.array(interpretationSchema).max(80) }).strict();
export interface MarkdownChunk { id: string; sourceId: string; heading: string; startLine: number; endLine: number; text: string }
export interface ImportDocument { id: string; title: string; path: string; characters: number; chunks: number }
export interface ImportBatch { token: string; documents: ImportDocument[]; warnings: string[] }
export interface ImportProgress { stage: string; completed: number; total: number; running: boolean }
export const citationSchema = z.object({ sourceId: z.string(), quote: z.string(), startLine: z.number().int().positive(), endLine: z.number().int().positive() }).strict();
export const importedSourceSchema = z.object({ id: z.string(), title: z.string(), path: z.string(), vaultPath: z.string().optional(), signature: z.string(), importedAt: z.string() }).strict();
export const understandingSchema = interpretationSchema.omit({ evidence: true }).extend({
  id: z.string(), citations: z.array(citationSchema).max(100), updatedAt: z.string(),
  history: z.array(z.object({ at: z.string(), understanding: z.string() })).max(8).default([]),
}).strict();
export type Understanding = z.infer<typeof understandingSchema>;
export type ImportedSource = z.infer<typeof importedSourceSchema>;
export interface UnderstandingDetail { entry: Understanding; sources: ImportedSource[] }
export interface ImportPreview { token: string; entries: (Understanding & { previous?: string })[]; warnings: string[] }
export const analyzeImportSchema = z.object({ token: z.string().uuid(), ids: z.array(z.string()).min(1).max(30) }).strict();
export const publishImportSchema = z.object({ token: z.string().uuid(), entries: z.array(z.object({ id: z.string(), title: z.string().trim().min(1).max(80), understanding: z.string().trim().min(12).max(1400) }).strict()).min(1).max(80) }).strict();
export const editUnderstandingSchema = z.object({ id: z.string(), title: z.string().trim().min(1).max(80), understanding: z.string().trim().min(12).max(1400) }).strict();
export const topicKey = (value: string) => value.normalize("NFC").toLocaleLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");

/** Keep line positions while excluding frontmatter, code, quotes and HTML comments. */
export function splitImportMarkdown(sourceId: string, markdown: string, size = 6000): MarkdownChunk[] {
  const lines = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  let yaml = lines[0] === "---", fence = "", comment = false, heading = "", start = 0, body = "";
  const result: MarkdownChunk[] = [];
  const flush = (end: number) => { if (body.trim()) result.push({ id: `${sourceId}:${result.length}`, sourceId, heading, startLine: start + 1, endLine: end, text: body }); body = ""; start = end; };
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (yaml) { if (i > 0 && /^(---|\.\.\.)\s*$/.test(line)) yaml = false; line = ""; }
    else if (comment || line.includes("<!--")) { comment = !line.includes("-->"); line = ""; }
    else {
      const mark = line.match(/^\s*(`{3,}|~{3,})/);
      if (mark) { if (!fence) fence = mark[1][0]; else if (mark[1][0] === fence) fence = ""; line = ""; }
      else if (fence || /^\s*>/.test(line)) line = "";
    }
    if (line.length > size) { flush(i); for (let j = 0; j < line.length; j += size) result.push({ id: `${sourceId}:${result.length}`, sourceId, heading, startLine: i + 1, endLine: i + 1, text: line.slice(j, j + size) }); start = i + 1; continue; }
    if (body.length + line.length + 1 > size) flush(i);
    const h = line.match(/^#{1,6}\s+(.+)/);
    if (h && !body.trim()) heading = h[1];
    body += `${line}\n`;
  }
  flush(lines.length); return result;
}
export function validateInterpretations(values: Interpretation[], chunks: MarkdownChunk[]): Interpretation[] {
  const byId = new Map(chunks.map(chunk => [chunk.id, chunk]));
  return values.map(raw => {
    const entry = interpretationSchema.parse(raw);
    for (const ref of entry.evidence) if (!byId.get(ref.chunkId)?.text.includes(ref.quote)) throw new Error("模型提供的原文依据无法核对，请重新整理。");
    const normalized = entry.understanding.replace(/\s/g, "");
    if (normalized.length >= 35 && chunks.some(chunk => chunk.text.replace(/\s/g, "").includes(normalized))) throw new Error("模型仅复制了原文，没有形成理解，请重新整理。");
    const key = topicKey(entry.key); if (!key) throw new Error("模型返回了空的主题键，请重新整理。");
    return { ...entry, key, confidence: entry.basis === "inferred" && entry.confidence === "high" ? "medium" : entry.confidence };
  });
}
export function understandingDocument(entry: Understanding, all: Understanding[], sources: ImportedSource[]): NoteDocument {
  const path = (id: string) => `理解/${id.replace("understanding:", "")}`;
  const uniqueSources = sources.filter(source => entry.citations.some(citation => citation.sourceId === source.id));
  const links = all.filter(other => other.id !== entry.id && entry.relatedKeys.some(key => topicKey(key) === other.key));
  const content = `${entry.understanding}\n\n判断：${entry.basis === "explicit" ? "文中明确表达" : "模型推断，尚待核实"}；把握：${entry.confidence}。${entry.caution ? `\n适用范围与保留：${entry.caution}` : ""}\n\n${uniqueSources.map(source => `来源：[[来源/${source.id}|${source.title}]]\n${entry.citations.filter(ref => ref.sourceId === source.id).map(ref => `L${ref.startLine}–${ref.endLine}：${ref.quote}`).join("\n")}`).join("\n\n")}\n\n${links.map(link => `[[${path(link.id)}|${link.title}]]`).join(" · ")}`;
  return { id: entry.id, title: entry.title, relativePath: `${path(entry.id)}.md`, content, frontmatter: "", excerpt: entry.understanding.slice(0, 180), updatedAt: entry.updatedAt };
}
