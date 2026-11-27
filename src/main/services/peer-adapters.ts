import { createHash } from "node:crypto";
import { listSourceNoteDocuments, getNotesSource } from "./notes";
import {
  readAiRecords,
  mutateAiRecords,
  upsertAiRecord,
} from "./knowledge-records";
import {
  mutateImportedStore,
  readImportedStore,
} from "./knowledge-import-store";
import { listSchedule, applySynchronizedEvents } from "./schedule";
import { configurePeerData, type PeerSource } from "./peer-data";
import type { PortableMemory, ReplicaRecord } from "../../shared/replica";
import { portableMemorySchema, portableNoteSchema } from "../../shared/replica";
import { knowledgeMetaSchema } from "../../shared/knowledge";
import type { NoteDocument } from "../../shared/domain";
import { portableScheduleEvent } from "../../shared/reminders";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const marker = "\n\n<!-- nexus-sync-source -->\n";
let notesCache:
  | { at: number; source: string; notes: NoteDocument[] }
  | undefined;
export function invalidatePeerSources() {
  notesCache = undefined;
}
export function initializePeerAdapters() {
  configurePeerData({ capture: captureSources, apply: applySources });
}
async function captureSources(): Promise<PeerSource[]> {
  const source = await getNotesSource();
  if (
    !notesCache ||
    notesCache.source !== source.directory ||
    Date.now() - notesCache.at > 10000
  )
    notesCache = {
      source: source.directory,
      at: Date.now(),
      notes: await listSourceNoteDocuments(),
    };
  const [events, ai, imported] = await Promise.all([
    listSchedule(),
    readAiRecords(),
    readImportedStore(),
  ]);
  const records: PeerSource[] = events.map((event) => ({
    kind: "event",
    id: event.id,
    data: portableScheduleEvent(event),
  }));
  for (const note of notesCache.notes) {
    if (note.content.length > 300000) continue;
    const id =
      "desktop_" + hash(source.directory + "\0" + note.id).slice(0, 40);
    records.push({
      kind: "note",
      id,
      data: portableNoteSchema.parse({
        id,
        title: note.title,
        content: note.content,
        updatedAt: note.updatedAt,
        provenance: `${source.mode === "obsidian" ? "Obsidian" : "电脑笔记"} · ${note.title}`,
        readOnlySource: true,
      }),
    });
  }
  for (const record of ai.records) {
    const id = record.key.startsWith("peer-sync:")
        ? record.key.slice(10)
        : record.note.id,
      parts = record.note.content.split(marker),
      evidence =
        parts[1]?.split("\n依据：")[1] ?? "用户已在电脑端保存的自述或对话记录";
    records.push({
      kind: "memory",
      id,
      data: portableMemorySchema.parse({
        id,
        title: record.note.title,
        content: parts[0].slice(0, 20000) || record.note.title,
        evidence: evidence.replace(/\n图片ID：[a-f0-9-]+$/i, "").slice(0, 2000),
        ...(parts[1]?.match(/\n图片ID：([a-f0-9-]{36})$/i)?.[1]
          ? { sourceImageId: parts[1].match(/\n图片ID：([a-f0-9-]{36})$/i)![1] }
          : {}),
        sourceLabel:
          parts[1]?.split("\n")[0]?.replace(/^来源：/, "") ||
          (record.origin === "questionnaire"
            ? "可选问卷 · 用户自述"
            : "NEXUS 电脑端对话"),
        confirmedAt: record.note.updatedAt,
        mentions: Math.max(
          1,
          Math.min(100000, ai.meta[record.note.id]?.mentionCount ?? 1),
        ),
      }),
    });
  }
  for (const entry of imported.entries) {
    const refs = entry.citations
      .map((citation) => {
        const title =
          imported.sources.find((source) => source.id === citation.sourceId)
            ?.title || "原文";
        return `${title} L${citation.startLine}–${citation.endLine}：${citation.quote}`;
      })
      .join("\n");
    records.push({
      kind: "memory",
      id: entry.id,
      data: portableMemorySchema.parse({
        id: entry.id,
        title: entry.title,
        content: entry.understanding,
        evidence: refs.slice(0, 2000),
        sourceLabel:
          `导入文章 · ${entry.basis === "inferred" ? "模型推断，待核实" : "文中明确表达"}${entry.caution ? " · " + entry.caution : ""}`.slice(
            0,
            500,
          ),
        confirmedAt: entry.updatedAt,
        mentions: Math.max(
          1,
          Math.min(100000, imported.meta[entry.id]?.mentionCount ?? 1),
        ),
      }),
    });
  }
  return records;
}
async function applySources(records: ReplicaRecord[]) {
  const events = records.filter((record) => record.kind === "event");
  if (events.length) await applySynchronizedEvents(events);
  const memories = records.filter((record) => record.kind === "memory");
  if (!memories.length) return;
  const imported = memories.filter((record) =>
      record.id.startsWith("understanding:"),
    ),
    normal = memories.filter(
      (record) => !record.id.startsWith("understanding:"),
    );
  if (imported.length)
    await mutateImportedStore((store) => {
      for (const record of imported) {
        const existing = store.entries.find((entry) => entry.id === record.id);
        if (!existing) continue;
        if (record.deleted) {
          store.entries = store.entries.filter(
            (entry) => entry.id !== record.id,
          );
          delete store.meta[record.id];
          continue;
        }
        const memory = record.data as PortableMemory;
        if (
          memory.title.length > 80 ||
          memory.content.length < 12 ||
          memory.content.length > 1400
        )
          throw Error("文章理解的标题需在 80 字内，正文需为 12–1400 字。");
        existing.history = [
          { at: existing.updatedAt, understanding: existing.understanding },
          ...existing.history,
        ].slice(0, 8);
        existing.title = memory.title;
        existing.understanding = memory.content;
        existing.updatedAt = memory.confirmedAt;
        store.meta[record.id] = knowledgeMetaSchema.parse({
          ...store.meta[record.id],
          mentionCount: memory.mentions,
        });
        store.revision++;
      }
    });
  if (normal.length)
    await mutateAiRecords((store) => {
      for (const record of normal) {
        const existing = store.records.find(
          (value) =>
            value.note.id === record.id ||
            value.key === "peer-sync:" + record.id,
        );
        if (record.deleted) {
          if (existing) {
            store.records = store.records.filter((value) => value !== existing);
            delete store.meta[existing.note.id];
          }
          continue;
        }
        const memory = record.data as PortableMemory,
          note = upsertAiRecord(store, {
            ...(existing ? { id: existing.note.id } : {}),
            key: existing?.key ?? "peer-sync:" + record.id,
            title: memory.title,
            content:
              memory.content +
              marker +
              `来源：${memory.sourceLabel}\n依据：${memory.evidence}${memory.sourceImageId ? "\n图片ID：" + memory.sourceImageId : ""}`,
            origin: existing?.origin ?? "conversation",
            personal: true,
            at: memory.confirmedAt,
          });
        store.meta[note.id] = knowledgeMetaSchema.parse({
          ...store.meta[note.id],
          personal: true,
          mentionCount: memory.mentions,
        });
      }
    });
}
