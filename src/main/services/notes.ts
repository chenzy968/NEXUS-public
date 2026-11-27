import { access, mkdir, open, readdir, readFile, realpath, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { app } from "electron";
import { separateLegacyKnowledge } from "./knowledge-records";
import {deletePeerNote,isPeerNoteId,listPeerNotes,readPeerNote,savePeerNote} from './peer-data';
import { archiveDeletion, discardRecycleEntry, type RecyclePayload } from "./recycle-bin";
import {
  noteDocumentSchema,
  noteCaptureInputSchema,
  noteInputSchema,
  type NoteDocument,
  type NoteInput,
  type NoteSummary,
  type NotesSource
} from "../../shared/domain";

interface NotesConfig {
  obsidianVaultPath?: string;
}
let notesWriteChain = Promise.resolve();
function withNotesLock<T>(operation: () => Promise<T>): Promise<T> {
  const result = notesWriteChain.then(operation); notesWriteChain = result.then(() => undefined, () => undefined); return result;
}
async function writeMarkdown(path: string, text: string): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  try { await writeFile(temp, text, "utf8"); await rename(temp, path); } finally { await rm(temp, { force: true }).catch(() => undefined); }
}

function configPath(): string {
  return join(app.getPath("userData"), "notes-config.json");
}

function localNotesDirectory(): string {
  return join(app.getPath("userData"), "notes");
}

async function readConfig(): Promise<NotesConfig> {
  try {
    const value = JSON.parse(await readFile(configPath(), "utf8")) as NotesConfig;
    return value && typeof value === "object" ? value : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    console.warn("Unable to read Notes configuration", error);
    return {};
  }
}

async function writeConfig(config: NotesConfig): Promise<void> {
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(configPath(), `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

async function isObsidianVault(path: string): Promise<boolean> {
  try {
    return (await stat(join(path, ".obsidian"))).isDirectory();
  } catch {
    return false;
  }
}

async function activeVaultPath(): Promise<string | null> {
  const config = await readConfig();
  const vaultPath = config.obsidianVaultPath;
  if (!vaultPath || !(await isObsidianVault(vaultPath))) return null;
  return resolve(vaultPath);
}

async function notesDirectory(): Promise<string> {
  return (await activeVaultPath()) ?? localNotesDirectory();
}

export async function getNotesSource(): Promise<NotesSource> {
  const vaultPath = await activeVaultPath();
  if (vaultPath) {
    return {
      mode: "obsidian",
      directory: vaultPath,
      vaultName: basename(vaultPath)
    };
  }
  const directory = localNotesDirectory();
  await mkdir(directory, { recursive: true });
  return { mode: "local", directory, vaultName: null };
}

export async function connectObsidianVault(vaultPath: string): Promise<NotesSource> {
  const resolved = resolve(vaultPath);
  if (!(await isObsidianVault(resolved))) {
    throw new Error("所选文件夹不是有效的 Obsidian vault（缺少 .obsidian 目录）。");
  }
  await withNotesLock(() => writeConfig({ obsidianVaultPath: resolved }));
  return getNotesSource();
}

export async function disconnectObsidianVault(): Promise<NotesSource> {
  await withNotesLock(() => writeConfig({}));
  return getNotesSource();
}

function encodeId(relativePath: string): string {
  return Buffer.from(relativePath.replaceAll("\\", "/"), "utf8").toString("base64url");
}

function decodeId(id: string): string {
  try {
    const relativePath = Buffer.from(id, "base64url").toString("utf8").replaceAll("\\", "/");
    if (!relativePath || isAbsolute(relativePath) || !/\.md$/i.test(relativePath) || relativePath.split("/").some(part => !part || part.startsWith(".") || /[:\u0000]/.test(part))) {
      throw new Error("Invalid note path");
    }
    return relativePath;
  } catch {
    throw new Error("Invalid note id");
  }
}

async function resolveNotePath(id: string): Promise<{ root: string; fullPath: string; relativePath: string }> {
  const root = await notesDirectory();
  const relativePath = decodeId(id);
  const fullPath = resolve(root, ...relativePath.split("/"));
  if (!fullPath.startsWith(`${resolve(root)}${sep}`)) throw new Error("Note path escaped vault");
  const realRoot = await realpath(root);
  let target = fullPath;
  while (true) {
    try { const actual = await realpath(target); if (actual !== realRoot && !actual.startsWith(`${realRoot}${sep}`)) throw new Error("笔记路径超出当前仓库。"); break; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; const parent = dirname(target); if (parent === target) throw error; target = parent; }
  }
  return { root, fullPath, relativePath };
}

async function collectMarkdownFiles(
  directory: string,
  prefix = "",
  output: string[] = []
): Promise<string[]> {
  if (output.length >= 5000) return output;
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (output.length >= 5000) break;
    if (entry.name.startsWith(".")) continue;
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      await collectMarkdownFiles(fullPath, nextPrefix, output);
    } else if (entry.isFile() && extname(entry.name).toLowerCase() === ".md") {
      output.push(nextPrefix);
    }
  }
  return output;
}

function parseFrontmatter(markdown: string): { frontmatter: string; body: string } {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return { frontmatter: "", body: markdown };
  return {
    frontmatter: match[0].trimEnd(),
    body: markdown.slice(match[0].length)
  };
}

function parseNote(
  id: string,
  relativePath: string,
  markdown: string,
  updatedAt: Date
): NoteDocument {
  const normalized = markdown.replace(/\r\n/g, "\n");
  const { frontmatter, body } = parseFrontmatter(normalized);
  const titleMatch = body.match(/^\s*#\s+(.+?)\s*(?:\n|$)/);
  const fallbackTitle = basename(relativePath, extname(relativePath));
  const title = titleMatch?.[1]?.trim() || fallbackTitle || "未命名笔记";
  const content = titleMatch
    ? body.slice(titleMatch[0].length).replace(/^\n+/, "")
    : body.replace(/^\n+/, "");
  const plain = content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_`>#-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return noteDocumentSchema.parse({
    id,
    title,
    excerpt: plain.slice(0, 180),
    updatedAt: updatedAt.toISOString(),
    relativePath: relativePath.replaceAll("/", "\\"),
    frontmatter,
    content
  });
}

async function noteFromRelativePath(relativePath: string): Promise<NoteDocument> {
  const { fullPath } = await resolveNotePath(encodeId(relativePath));
  const [markdown, fileStat] = await Promise.all([readFile(fullPath, "utf8"), stat(fullPath)]);
  return parseNote(encodeId(relativePath), relativePath, markdown, fileStat.mtime);
}

export async function listNotes(): Promise<NoteSummary[]> {
  return (await listNoteDocuments()).map(({ id, title, excerpt, updatedAt, relativePath }) => ({ id, title, excerpt, updatedAt, relativePath })).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
}
export async function listSourceNoteDocuments(): Promise<NoteDocument[]> {
  const directory = await notesDirectory();
  await mkdir(directory, { recursive: true });
  const relativePaths = await collectMarkdownFiles(directory);
  const notes: NoteDocument[] = [];
  for (let index = 0; index < relativePaths.length; index += 32) {
    const results = await Promise.allSettled(relativePaths.slice(index, index + 32).map(path => noteFromRelativePath(path)));
    for (const result of results) if (result.status === "fulfilled") notes.push(result.value);
  }
  return separateLegacyKnowledge(directory, notes);
}
export async function listNoteDocuments(): Promise<NoteDocument[]> {return [...await listSourceNoteDocuments(),...await listPeerNotes()];}

export async function searchNotes(query: string, limit = 5): Promise<NoteDocument[]> {
  const notes = await listNoteDocuments();
  const normalizedQuery = query.toLocaleLowerCase().trim();
  if (!normalizedQuery) return notes.slice(0, limit);

  const segments = normalizedQuery
    .split(/[\s,，。！？!?;；:：/\\()[\]{}"'“”]+/)
    .filter((segment) => segment.length >= 2);
  const terms = new Set(segments);
  for (const segment of segments) {
    if (!/[\u3400-\u9fff]/.test(segment) || segment.length < 4) continue;
    for (let index = 0; index < segment.length - 1; index += 1) {
      terms.add(segment.slice(index, index + 2));
    }
  }

  return notes
    .map((note) => {
      const title = note.title.toLocaleLowerCase();
      const path = note.relativePath.toLocaleLowerCase();
      const searchable = `${note.frontmatter}\n${note.content}`.toLocaleLowerCase();
      let score = title.includes(normalizedQuery) ? 1000 : 0;
      for (const term of terms) {
        if (title.includes(term)) score += 120;
        if (path.includes(term)) score += 40;
        const occurrences = searchable.split(term).length - 1;
        score += Math.min(80, occurrences * 12);
      }
      return { note, score };
    })
    .filter((entry) => entry.score > 0)
    .sort(
      (left, right) =>
        right.score - left.score ||
        right.note.updatedAt.localeCompare(left.note.updatedAt)
    )
    .slice(0, Math.min(10, Math.max(1, limit)))
    .map((entry) => entry.note);
}

export async function readNote(id: string): Promise<NoteDocument | null> {
  if(isPeerNoteId(id))return readPeerNote(id);
  try {
    const { relativePath } = await resolveNotePath(id);
    return await noteFromRelativePath(relativePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function safeFileBase(title: string): string {
  const cleaned = title
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 96);
  return cleaned || "NEXUS Note";
}

async function uniqueRelativePath(root: string, title: string): Promise<string> {
  const base = safeFileBase(title);
  let candidate = `${base}.md`;
  let counter = 2;
  while (true) {
    try {
      await access(join(root, candidate));
      candidate = `${base} ${counter}.md`;
      counter += 1;
    } catch {
      return candidate;
    }
  }
}

export async function saveNote(input: NoteInput): Promise<NoteDocument> {
  return withNotesLock(() => saveNoteUnlocked(input));
}

/** Holds the selected vault stable and restores Markdown files if the batch cannot commit. */
export async function withNotesTransaction<T>(
  expectedDirectory: string,
  operation: (notes: {
    read(id: string): Promise<NoteDocument | null>;
    save(input: NoteInput): Promise<NoteDocument>;
  }) => Promise<T>,
): Promise<T> {
  return withNotesLock(async () => {
    const root = await notesDirectory();
    if (resolve(root) !== resolve(expectedDirectory))
      throw new Error("笔记位置已更换，请重新打开问卷。");
    await mkdir(root, { recursive: true });
    const snapshots = new Map<string, string | null>();
    try {
      return await operation({
        read: readNote,
        save: async (input) => {
          const parsed = noteInputSchema.parse(input);
          const id =
            parsed.id ?? encodeId(await uniqueRelativePath(root, parsed.title));
          const { fullPath } = await resolveNotePath(id);
          if (!snapshots.has(fullPath)) {
            try {
              snapshots.set(fullPath, await readFile(fullPath, "utf8"));
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== "ENOENT")
                throw error;
              snapshots.set(fullPath, null);
            }
          }
          return saveNoteUnlocked({ ...parsed, id });
        },
      });
    } catch (error) {
      const failures: unknown[] = [];
      for (const [path, original] of [...snapshots].reverse()) {
        try {
          if (original === null)
            await unlink(path).catch((cause) => {
              if ((cause as NodeJS.ErrnoException).code !== "ENOENT")
                throw cause;
            });
          else await writeMarkdown(path, original);
        } catch (cause) {
          failures.push(cause);
        }
      }
      if (failures.length)
        throw new AggregateError(
          [error, ...failures],
          "问卷保存失败，部分笔记无法恢复，请检查笔记目录。",
        );
      throw error;
    }
  });
}
async function saveNoteUnlocked(input: NoteInput): Promise<NoteDocument> {
  const parsed = noteInputSchema.parse(input);
  if(parsed.id&&isPeerNoteId(parsed.id))return savePeerNote(parsed);
  const root = await notesDirectory();
  await mkdir(root, { recursive: true });

  let relativePath: string;
  let frontmatter = parsed.frontmatter ?? "";
  if (parsed.id) {
    const resolved = await resolveNotePath(parsed.id);
    relativePath = resolved.relativePath;
    if (parsed.frontmatter === undefined) {
      try {
        const current = await readFile(resolved.fullPath, "utf8");
        frontmatter = parseFrontmatter(current.replace(/\r\n/g, "\n")).frontmatter;
      } catch {
        // New override or missing file still gets saved below.
      }
    }
  } else {
    relativePath = await uniqueRelativePath(root, parsed.title);
  }

  const fullPath = join(root, ...relativePath.split("/"));
  await mkdir(dirname(fullPath), { recursive: true });
  const sections = [
    frontmatter.trim(),
    `# ${parsed.title.replace(/\s+/g, " ").trim()}`,
    parsed.content.replace(/\r\n/g, "\n").trim()
  ].filter(Boolean);
  const markdown = `${sections.join("\n\n")}\n`;
  await writeMarkdown(fullPath, markdown);
  return parseNote(encodeId(relativePath), relativePath, markdown, new Date());
}

export async function deleteNote(id: string): Promise<void> {
  return withNotesLock(() => deleteNoteUnlocked(id));
}
async function deleteNoteUnlocked(id: string): Promise<void> {
  if(isPeerNoteId(id))return deletePeerNote(id);
  const { root, fullPath, relativePath } = await resolveNotePath(id);
  let markdown: string;
  try {
    markdown = await readFile(fullPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return;
  }
  const title = parseFrontmatter(markdown).body.match(/^#\s+([^\r\n]+)/m)?.[1].trim().slice(0, 240) || basename(relativePath, extname(relativePath));
  const entry = await archiveDeletion({ type: "markdown", noteId: id, title, directory: await realpath(root), relativePath, markdown });
  try { await unlink(fullPath); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    await discardRecycleEntry(entry).catch(console.warn);
    throw error;
  }
}

export function restoreMarkdownNote(note: Extract<RecyclePayload, { type: "markdown" }>): Promise<void> {
  return withNotesLock(async () => {
    const source = await getNotesSource();
    if (await realpath(source.directory) !== note.directory) throw new Error("请先切回原来的笔记仓库，再恢复这篇笔记。");
    const { fullPath } = await resolveNotePath(note.noteId);
    await mkdir(dirname(fullPath), { recursive: true });
    const file = await open(fullPath, "wx").catch(async (error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
      if (await readFile(fullPath, "utf8") === note.markdown) return null;
      throw new Error("原位置已有同名笔记，请先移开或重命名它。");
    });
    if (!file) return;
    try { await file.writeFile(note.markdown, "utf8"); }
    catch (error) {
      await file.close().catch(console.warn);
      await unlink(fullPath).catch(console.warn);
      throw error;
    }
    await file.close();
  });
}

export async function captureNote(text: string): Promise<NoteDocument> {
  return withNotesLock(() => captureNoteUnlocked(text));
}
async function captureNoteUnlocked(text: string): Promise<NoteDocument> {
  const parsed = noteCaptureInputSchema.parse({ text });
  const root = await notesDirectory();
  await mkdir(root, { recursive: true });
  const relativePath = "NEXUS Inbox.md";
  const { fullPath } = await resolveNotePath(encodeId(relativePath));
  let markdown = "";
  try {
    markdown = await readFile(fullPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    markdown = "# NEXUS Inbox\n";
  }

  const timestamp = new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(new Date());
  const lines = parsed.text.replace(/\r\n/g, "\n").split("\n");
  const entry = [`- ${timestamp} — ${lines[0]}`, ...lines.slice(1).map((line) => `  ${line}`)].join("\n");
  const next = `${markdown.trimEnd()}\n\n${entry}\n`;
  await writeMarkdown(fullPath, next);
  return parseNote(encodeId(relativePath), relativePath, next, new Date());
}

export async function obsidianUriForNote(id: string): Promise<string | null> {
  if(isPeerNoteId(id))return null;
  const vaultPath = await activeVaultPath();
  if (!vaultPath) return null;
  const { relativePath } = await resolveNotePath(id);
  const file = relativePath.replace(/\.md$/i, "").replaceAll("\\", "/");
  return `obsidian://open?vault=${encodeURIComponent(basename(vaultPath))}&file=${encodeURIComponent(file)}`;
}

export async function appendNote(id: string, content: string): Promise<NoteDocument> {
  return withNotesLock(async () => {
    const current = await readNote(id);
    if (!current) throw new Error("笔记已不存在。");
    return saveNoteUnlocked({ id, title: current.title, content: `${current.content.trimEnd()}\n\n${content}`, frontmatter: current.frontmatter });
  });
}
