import { useEffect, useState, type KeyboardEvent } from "react";
import {
  ExternalLink,
  FilePlus2,
  FolderOpen,
  Link2,
  NotebookPen,
  RefreshCw,
  Save,
  Trash2,
  Unplug
} from "lucide-react";
import { useNexusData } from "../../lib/NexusDataContext";

export function NotesView({ initialNoteId, preserveDraft = false }: { initialNoteId?: string; preserveDraft?: boolean } = {}) {
  const {
    notes,
    notesSource,
    refreshNotes,
    readNote,
    saveNote,
    deleteNote,
    connectObsidian,
    disconnectObsidian,
    revealNotesSource,
    openNoteInObsidian
  } = useNexusData();
  const [selectedId, setSelectedId] = useState<string | null>(initialNoteId ?? null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState("选择或新建笔记。");

  async function openNote(id: string) {
    const note = await readNote(id);
    if (!note) return;
    setSelectedId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setDirty(false);
    setStatus(`已打开 · ${new Date(note.updatedAt).toLocaleString("zh-CN")}`);
  }
  useEffect(() => { if (initialNoteId && !(preserveDraft && dirty)) void openNote(initialNoteId); }, [initialNoteId]);

  useEffect(() => {
    if (dirty && !selectedId) return;
    if (selectedId && notes.some((note) => note.id === selectedId)) return;
    if (notes.length > 0) {
      void openNote(notes[0].id);
    } else if (!dirty) {
      setSelectedId(null);
      setTitle("");
      setContent("");
      setStatus("暂无笔记");
    }
  }, [notes, selectedId, dirty]);

  function newNote() {
    setSelectedId(null);
    setTitle("新笔记");
    setContent("");
    setDirty(true);
    setStatus("未保存");
  }

  async function saveCurrent() {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setStatus("标题不能为空。");
      return;
    }
    try {
      const saved = await saveNote({
        id: selectedId ?? undefined,
        title: trimmedTitle,
        content
      });
      setSelectedId(saved.id);
      setTitle(saved.title);
      setDirty(false);
      setStatus(`已保存 · ${new Date(saved.updatedAt).toLocaleTimeString("zh-CN")}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "保存失败。");
    }
  }

  async function removeCurrent() {
    if (!selectedId) {
      setSelectedId(null);
      setTitle("");
      setContent("");
      setDirty(false);
      return;
    }
    if (!window.confirm(`将“${title || "未命名笔记"}”移入回收站？`)) {
      return;
    }
    await deleteNote(selectedId);
    setSelectedId(null);
    setDirty(false);
    setStatus("笔记已移入回收站。");
  }

  function handleEditorKeyDown(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void saveCurrent();
    }
  }

  async function connectVault() {
    try {
      const source = await connectObsidian();
      if (source) {
        setStatus(`已连接 Obsidian vault：${source.vaultName}`);
      }
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : "连接 Obsidian vault 失败。");
    }
  }

  async function disconnectVault() {
    try {
      await disconnectObsidian();
      setSelectedId(null);
      setStatus("已切换到本地笔记。");
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : "断开连接失败。");
    }
  }

  async function openCurrentInObsidian() {
    if (!selectedId) return;
    try {
      await openNoteInObsidian(selectedId);
      setStatus("已在 Obsidian 中打开当前笔记。");
    } catch (cause) {
      setStatus(cause instanceof Error ? cause.message : "无法打开 Obsidian。");
    }
  }

  return (
    <main className="plugin-page notes-page">
      <header className="plugin-page-header">
        <div>
          <span className="plugin-eyebrow"><NotebookPen size={13} />NEXUS NOTES</span>
          <h1>笔记</h1>
        </div>
        <div className="notes-source-actions">
          <button
            type="button"
            className="plugin-secondary-button"
            onClick={() => void revealNotesSource()}
          >
            <FolderOpen size={14} />
            打开文件夹
          </button>
          <button
            type="button"
            className="plugin-secondary-button"
            aria-label="刷新笔记列表"
            onClick={() => void refreshNotes()}
          >
            <RefreshCw size={14} />
            刷新
          </button>
          {notesSource?.mode === "obsidian" ? (
            <button
              type="button"
              className="obsidian-connected-pill"
              title="断开 Obsidian vault"
              onClick={() => void disconnectVault()}
            >
              <span />
              Obsidian · {notesSource.vaultName}
              <Unplug size={12} />
            </button>
          ) : (
            <button
              type="button"
              className="connector-button"
              onClick={() => void connectVault()}
            >
              <Link2 size={14} />
              连接 Obsidian
            </button>
          )}
          <button type="button" className="plugin-primary-button" onClick={newNote}>
            <FilePlus2 size={15} />
            新建笔记
          </button>
        </div>
      </header>

      <div className="notes-workspace">
        <aside className="notes-list" aria-label="笔记列表">
          {notes.length === 0 ? (
            <div className="plugin-empty-state">暂无笔记</div>
          ) : null}
          {notes.map((note) => (
            <button
              type="button"
              key={note.id}
              className={`note-list-item ${selectedId === note.id ? "is-active" : ""}`}
              onClick={() => void openNote(note.id)}
            >
              <strong>{note.title}</strong>
              <span>{note.excerpt || "暂无内容"}</span>
              <time>
                {note.relativePath || "本地笔记"}
                {" · "}
                {new Date(note.updatedAt).toLocaleString("zh-CN")}
              </time>
            </button>
          ))}
        </aside>

        <section className="note-editor" onKeyDown={handleEditorKeyDown}>
          <div className="note-editor-toolbar">
            <span className={`editor-save-state ${dirty ? "is-dirty" : ""}`}>
              <i />
              {dirty ? "有未保存修改" : "已同步"}
            </span>
            <button
              type="button"
              className="plugin-secondary-button"
              onClick={() => void removeCurrent()}
            >
              <Trash2 size={14} />
              删除
            </button>
            {notesSource?.mode === "obsidian" && selectedId && !selectedId.startsWith('sync_') ? (
              <button
                type="button"
                className="plugin-secondary-button"
                onClick={() => void openCurrentInObsidian()}
              >
                <ExternalLink size={14} />
                在 Obsidian 打开
              </button>
            ) : null}
            <button
              type="button"
              className="plugin-primary-button"
              onClick={() => void saveCurrent()}
            >
              <Save size={14} />
              保存
            </button>
          </div>
          <input
            className="note-title-input"
            value={title}
            placeholder="笔记标题"
            aria-label="笔记标题"
            onChange={(event) => {
              setTitle(event.target.value);
              setDirty(true);
            }}
          />
          <textarea
            className="note-content-input"
            value={content}
            placeholder={"开始记录 Markdown…\n\n# 标题\n- 列表\n- **重点**"}
            aria-label="Markdown 内容"
            onChange={(event) => {
              setContent(event.target.value);
              setDirty(true);
            }}
          />
          <footer className="note-status-bar">
            <span>
              {notesSource?.mode === "obsidian"
                ? `来源：Obsidian · ${notesSource.vaultName}`
                : "来源：NEXUS 本地笔记"}
              {" · "}
              {status}
            </span>
            <span>{content.length} 字符 · Markdown</span>
          </footer>
        </section>
      </div>
    </main>
  );
}
