import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import initSqlJs, { type Database, type SqlValue } from "sql.js";
import { textTerms } from "../../shared/knowledge.ts";
import type { ConversationHistory, ConversationSummary, ConversationTurn, MobileConversationTurn } from "../../shared/conversation-memory.ts";

const day = 86_400_000;
const terms = (text: string) => [...new Set(textTerms(text).filter(term => term.length >= 2))];
const commonCues = new Set(terms("你好 谢谢 晚安 今天 昨天 明天 现在 这个 那个 什么 怎么 为什么 之前 以前 一下 用户 记得 继续 助手 回答"));
type Source = ConversationSummary["source"];

function rows(db: Database, sql: string, params: SqlValue[] = []) {
  const statement = db.prepare(sql);
  try {
    statement.bind(params);
    const result = [];
    while (statement.step()) result.push(statement.getAsObject());
    return result;
  } finally { statement.free(); }
}

function turnFromRow(row: Record<string, SqlValue>): ConversationTurn {
  return { id: String(row.id), conversationId: String(row.conversation), at: String(row.at), user: String(row.user), assistant: String(row.assistant) };
}

export function stableTurnId(...parts: (string | number)[]) {
  const id = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-4${id.slice(13, 16)}-8${id.slice(17, 20)}-${id.slice(20, 32)}`;
}

export function recallWeight(at: number, lastUsed: number, now: number, direct: boolean) {
  const age = Math.max(0, (now - at) / day);
  const retention = age < 7 ? 1 : age < 30 ? .78 : age < 90 ? .52 : .28;
  const cooldown = lastUsed && now - lastUsed < 30 * 60_000 ? .45 : 1;
  return (direct ? Math.max(.48, retention) : retention) * cooldown;
}

export class ConversationStore {
  private db?: Promise<Database>;
  private chain: Promise<unknown> = Promise.resolve();
  private readonly path: string;

  constructor(path: string) { this.path = path; }

  private database() {
    return this.db ??= (async () => {
      const SQL = await initSqlJs();
      const bytes = await readFile(this.path).catch(error => {
        if (error.code !== "ENOENT") throw error;
        return undefined;
      });
      const db = new SQL.Database(bytes);
      db.run(`CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, title TEXT NOT NULL, source TEXT NOT NULL, at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS turns (id TEXT UNIQUE NOT NULL, conversation TEXT NOT NULL, at TEXT NOT NULL,
          user TEXT NOT NULL, assistant TEXT NOT NULL, reviewed INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0, reinforced INTEGER NOT NULL DEFAULT 0);
        CREATE INDEX IF NOT EXISTS turn_conversation ON turns (conversation);
        CREATE INDEX IF NOT EXISTS turn_review ON turns (reviewed, at);
        CREATE TABLE IF NOT EXISTS edges (a TEXT NOT NULL, b TEXT NOT NULL, weight REAL NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (a,b));
        CREATE VIRTUAL TABLE IF NOT EXISTS turn_search USING fts4(id, words, tokenize=unicode61);
        CREATE TABLE IF NOT EXISTS mobile_cursors (peer TEXT PRIMARY KEY, cursor INTEGER NOT NULL);`);
      return db;
    })().catch(error => { this.db = undefined; throw error; });
  }

  private access<T>(work: (db: Database) => T, write = false): Promise<T> {
    const job = this.chain.then(async () => {
      const db = await this.database();
      if (!write) return work(db);
      db.run("BEGIN");
      let value: T;
      try { value = work(db); db.run("COMMIT"); }
      catch (error) { db.run("ROLLBACK"); throw error; }
      const temp = `${this.path}.${randomUUID()}.tmp`;
      try {
        await mkdir(dirname(this.path), { recursive: true });
        await writeFile(temp, db.export());
        await rename(temp, this.path);
      } catch (error) {
        db.close();
        this.db = undefined;
        throw error;
      } finally { await rm(temp, { force: true }).catch(() => undefined); }
      return value;
    });
    this.chain = job.catch(() => undefined);
    return job;
  }

  private put(db: Database, turn: ConversationTurn, source: Source, reviewed: boolean, cues: string[] = []) {
    db.run("INSERT OR IGNORE INTO turns (id,conversation,at,user,assistant,reviewed) VALUES (?,?,?,?,?,?)",
      [turn.id, turn.conversationId, turn.at, turn.user, turn.assistant, Number(reviewed)]);
    if (!db.getRowsModified()) return;
    db.run("INSERT INTO conversations VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET at=max(at,excluded.at)",
      [turn.conversationId, turn.user.replace(/\s+/g, " ").trim().slice(0, 70) || "对话", source, turn.at]);
    db.run("INSERT INTO turn_search (id,words) VALUES (?,?)", [turn.id, terms(`${turn.user}\n${turn.assistant}`).join(" ")]);
    const previous = rows(db, "SELECT id FROM turns WHERE conversation=? AND id<>? ORDER BY rowid DESC LIMIT 1", [turn.conversationId, turn.id])[0];
    const time = Date.parse(turn.at);
    if (previous) this.link(db, String(previous.id), turn.id, .45, time);
    const linked = [...new Set(cues.slice(0, 3))];
    for (const [index, id] of linked.entries()) {
      this.link(db, id, turn.id, .38, time);
      for (const other of linked.slice(0, index)) this.link(db, id, other, .18, time);
      db.run("UPDATE turns SET used=max(used,?), reinforced=max(reinforced,?) WHERE id=?", [time, time, id]);
    }
  }

  private link(db: Database, a: string, b: string, weight: number, at: number) {
    const ids = [a, b].sort();
    const prior = rows(db, "SELECT weight,at FROM edges WHERE a=? AND b=?", ids)[0];
    const last = Number(prior?.at ?? at);
    const strength = Math.min(1.6, Number(prior?.weight ?? 0) * Math.exp(-Math.max(0, at - last) / (30 * day)) + weight);
    db.run(`INSERT INTO edges VALUES (?,?,?,?) ON CONFLICT(a,b) DO UPDATE SET
      weight=excluded.weight, at=excluded.at`, [...ids, strength, Math.max(at, last)]);
  }

  save(turns: ConversationTurn[], source: Source, reviewed = false, cues: { id: string; reinforce: boolean }[] = []) {
    if (!turns.length) return Promise.resolve();
    return this.access(db => {
      const reinforced = cues.filter(cue => cue.reinforce).map(cue => cue.id);
      for (const turn of turns) this.put(db, turn, source, reviewed, reinforced);
      const used = Date.parse(turns.at(-1)!.at);
      for (const cue of cues) db.run("UPDATE turns SET used=max(used,?) WHERE id=?", [used, cue.id]);
    }, true);
  }

  cursor(peer: string) {
    return this.access(db => Number(rows(db, "SELECT cursor FROM mobile_cursors WHERE peer=?", [peer])[0]?.cursor ?? 0));
  }

  importMobile(peer: string, after: number, turns: MobileConversationTurn[]) {
    return this.access(db => {
      let cursor = Number(rows(db, "SELECT cursor FROM mobile_cursors WHERE peer=?", [peer])[0]?.cursor ?? 0);
      if (after > cursor) throw Error("手机会话缺少同步批次。");
      for (const turn of turns) {
        if (turn.sequence <= cursor) continue;
        if (turn.sequence !== cursor + 1) throw Error("手机会话序号不连续。");
        this.put(db, { ...turn, id: stableTurnId(peer, turn.id), conversationId: stableTurnId(peer, turn.conversationId) }, "android", false);
        cursor = turn.sequence;
      }
      db.run("INSERT INTO mobile_cursors VALUES (?,?) ON CONFLICT(peer) DO UPDATE SET cursor=excluded.cursor", [peer, cursor]);
    }, true);
  }

  list(): Promise<ConversationSummary[]> {
    return this.access(db => rows(db, "SELECT id,title,source,at FROM conversations ORDER BY at DESC,id") as unknown as ConversationSummary[]);
  }

  source(conversation: string) {
    return this.access(db => rows(db, "SELECT source FROM conversations WHERE id=?", [conversation])[0]?.source as Source | undefined);
  }

  history(conversation: string, before = Number.MAX_SAFE_INTEGER): Promise<ConversationHistory> {
    return this.access(db => {
      const page = rows(db, "SELECT rowid,* FROM turns WHERE conversation=? AND rowid<? ORDER BY rowid DESC LIMIT 41", [conversation, before]);
      const turns = page.slice(0, 40);
      return { turns: turns.map(turnFromRow).reverse(), before: page.length > 40 ? Number(turns.at(-1)?.rowid) : null };
    });
  }

  pending() {
    return this.access(db => rows(db, "SELECT * FROM turns WHERE reviewed=0 ORDER BY at,rowid LIMIT 6").map(turnFromRow));
  }

  reviewed(ids: string[]) {
    return this.access(db => { for (const id of ids) db.run("UPDATE turns SET reviewed=1 WHERE id=?", [id]); }, true);
  }

  recall(query: string, focus: string, conversation: string | undefined, now = Date.now()) {
    const userTerms = new Set(terms(focus).filter(term => !commonCues.has(term)));
    const keywords = [...new Set([...terms(query), ...userTerms])].filter(term => !commonCues.has(term)).slice(0, 36);
    if (!keywords.length) return Promise.resolve([]);
    return this.access(db => {
      const match = keywords.map(term => `"${term}"`).join(" OR ");
      const candidates = rows(db, `SELECT t.* FROM turn_search JOIN turns t ON t.id=turn_search.id
        WHERE turn_search MATCH ? AND t.rowid NOT IN (SELECT rowid FROM turns WHERE conversation=? ORDER BY rowid DESC LIMIT 8)
        ORDER BY t.rowid DESC LIMIT 240`, [match, conversation ?? ""]);
      const documents = candidates.map(row => ({ row, terms: new Set(terms(`${row.user}\n${row.assistant}`)) }));
      const counts = new Map(keywords.map(word => [word, documents.filter(doc => doc.terms.has(word)).length]));
      const direct = documents.map(({ row, terms: words }) => {
        const hits = keywords.filter(term => words.has(term));
        const explicit = hits.some(term => /[a-z0-9]/i.test(term) && (counts.get(term) ?? 0) <= 8);
        const score = hits.reduce((sum, hit) => sum + 1 + Math.log((documents.length + 1) / ((counts.get(hit) ?? 0) + 1)), 0);
        const strong = explicit || (hits.length >= 3 && score >= 6);
        return { row, hits, score: score / Math.sqrt(Math.max(8, words.size)), strong,
          reinforced: strong && hits.some(term => userTerms.has(term)) };
      }).filter(candidate => candidate.score > 0).sort((a,b) => b.score - a.score).slice(0, 12);
      const related = new Map<string, { row: Record<string, SqlValue>; weight: number; clues: Set<string> }>();
      for (const seed of direct.slice(0, 6)) {
        const neighbors = rows(db, `SELECT t.*, e.weight, e.at AS edge_at FROM edges e
          JOIN turns t ON t.id=CASE WHEN e.a=? THEN e.b ELSE e.a END
          WHERE (e.a=? OR e.b=?) AND t.rowid NOT IN (SELECT rowid FROM turns WHERE conversation=? ORDER BY rowid DESC LIMIT 8)
          ORDER BY e.at DESC LIMIT 18`,
          [seed.row.id, seed.row.id, seed.row.id, conversation ?? ""]);
        for (const row of neighbors) {
          const id = String(row.id);
          const strength = Number(row.weight) * Math.exp(-Math.max(0, now - Number(row.edge_at)) / (30 * day));
          if (strength < .05) continue;
          const previous = related.get(id);
          const clue = seed.hits.find(term => !previous?.clues.has(term));
          if (!clue) continue;
          const clues = previous?.clues ?? new Set<string>();
          clues.add(clue);
          related.set(id, { row, weight: (previous?.weight ?? 0) + strength * seed.score, clues });
        }
      }
      const ranked = direct.map(item => ({ ...item,
        score: item.score + Math.min(1.4, related.get(String(item.row.id))?.weight ?? 0) }));
      for (const [id, entry] of related) if (entry.clues.size >= 2 && !ranked.some(item => item.row.id === id))
        ranked.push({ row: entry.row, hits: [], score: Math.min(1.4, entry.weight), strong: false, reinforced: false });
      return ranked.map(item => ({ ...item, score: item.score * recallWeight(
        Math.max(Date.parse(String(item.row.at)), Number(item.row.reinforced)), Number(item.row.used), now, item.strong,
      ) })).filter(item => item.score >= .3 || item.strong)
        .sort((a,b) => b.score - a.score).slice(0, 3)
        .map(({ row, reinforced }) => ({ ...turnFromRow(row), reinforce: reinforced }));
    });
  }

}
