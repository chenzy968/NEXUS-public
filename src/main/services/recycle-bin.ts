import { randomUUID } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { z } from "zod";
import { scheduleEventSchema } from "../../shared/domain";
import { portableNoteSchema } from "../../shared/replica";
import { recycleRetentionMs, type RecycleItem } from "../../shared/recycle-bin";
import { writeJsonAtomic } from "./settings-store";

const itemId = z.string().uuid();
const payloadSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("schedule"), event: scheduleEventSchema, linkedChildren: z.array(itemId) }),
  z.object({ type: z.literal("markdown"), noteId: z.string(), title: z.string(), directory: z.string(), relativePath: z.string(), markdown: z.string() }),
  z.object({ type: z.literal("peer-note"), note: portableNoteSchema }),
]);
const entrySchema = z.object({ id: itemId, deletedAt: z.string().datetime(), payload: payloadSchema });
export type RecyclePayload = z.infer<typeof payloadSchema>;
type Entry = z.infer<typeof entrySchema>;
const directory = () => join(app.getPath("userData"), "recycle-bin");
const entryPath = (id: string) => join(directory(), `${itemId.parse(id)}.json`);
const expiresAt = (entry: Entry) => Date.parse(entry.deletedAt) + recycleRetentionMs;
let restores = Promise.resolve();

export async function archiveDeletion(payload: RecyclePayload): Promise<string> {
  const entry = entrySchema.parse({ id: randomUUID(), deletedAt: new Date().toISOString(), payload });
  await writeJsonAtomic(entryPath(entry.id), entry);
  return entry.id;
}

export function discardRecycleEntry(id: string): Promise<void> {
  return rm(entryPath(id), { force: true });
}

async function readEntry(id: string): Promise<Entry | null> {
  try {
    const entry = entrySchema.parse(JSON.parse(await readFile(entryPath(id), "utf8")));
    if (entry.id !== id) throw new Error("回收站记录身份不符。");
    return entry;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function listRecycleBin(now = Date.now()): Promise<RecycleItem[]> {
  let names: string[];
  try { names = await readdir(directory()); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const entries: RecycleItem[] = [];
  for (const name of names) {
    if (!name.endsWith(".json") || !itemId.safeParse(name.slice(0, -5)).success) continue;
    const entry = await readEntry(name.slice(0, -5));
    if (!entry) continue;
    if (expiresAt(entry) <= now) { await discardRecycleEntry(entry.id); continue; }
    const { payload } = entry;
    entries.push({
      id: entry.id, deletedAt: entry.deletedAt, expiresAt: new Date(expiresAt(entry)).toISOString(),
      ...(payload.type === "schedule"
        ? { kind: "schedule", title: payload.event.title, detail: payload.event.startAt }
        : { kind: "note", title: payload.type === "markdown" ? payload.title : payload.note.title,
          detail: payload.type === "markdown" ? payload.relativePath : "同步笔记" }),
    });
  }
  return entries.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

export function restoreRecycleEntry(id: unknown, restore: (payload: RecyclePayload) => Promise<void>): Promise<void> {
  const key = itemId.parse(id);
  const result = restores.then(async () => {
    const entry = await readEntry(key);
    if (!entry) throw new Error("这条记录已恢复或不存在。");
    if (expiresAt(entry) <= Date.now()) {
      await discardRecycleEntry(key);
      throw new Error("这条记录已超过 30 天恢复期限。");
    }
    await restore(entry.payload);
    await discardRecycleEntry(key);
  });
  restores = result.catch(() => undefined);
  return result;
}
