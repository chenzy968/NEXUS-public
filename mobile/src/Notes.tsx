import { useEffect, useRef, useState } from "react";
import { Plus, Search, Trash2, Download, FileText } from "lucide-react";
import { canonical, type PortableNote } from "../../src/shared/replica";
import { mobileStore } from "./store";
import { storage } from "./storage";
import { Back, Empty, useAction } from "./ui";
export function Notes() {
  const [query, setQuery] = useState(""),
    [edit, setEdit] = useState<PortableNote | null>(null);
  const action = useAction(),
    base = useRef("null");
  const notes = mobileStore
    .records<PortableNote>("note")
    .filter((note) =>
      (note.title + " " + note.content)
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  useEffect(() => {
    const back = () => {
      if (!edit || confirm("返回列表？尚未保存的修改会丢失。")) setEdit(null);
    };
    window.addEventListener("nexus-back", back);
    return () => window.removeEventListener("nexus-back", back);
  }, [edit]);
  if (edit)
    return (
      <section className="page note-editor">
        <div className="page-tools">
          <Back onClick={() => setEdit(null)} />
          <div className="inline">
            <button
              className="icon"
              aria-label="导出 Markdown"
              onClick={() =>
                void action(() =>
                  storage.exportMarkdown(
                    edit.title,
                    `# ${edit.title}\n\n${edit.content}\n`,
                  ),
                )
              }
            >
              <Download size={20} />
            </button>
            <button
              className="primary small"
              onClick={() =>
                void action(async () => {
                  await mobileStore.put(
                    "note",
                    edit.id,
                    {
                      ...edit,
                      title: edit.title.trim() || "未命名笔记",
                      updatedAt: new Date().toISOString(),
                    },
                    false,
                    base.current,
                  );
                  setEdit(null);
                })
              }
            >
              {edit.readOnlySource ? "另存为笔记" : "保存"}
            </button>
          </div>
        </div>
        <input
          className="note-title"
          aria-label="笔记标题"
          placeholder="标题"
          value={edit.title}
          maxLength={240}
          onChange={(event) => setEdit({ ...edit, title: event.target.value })}
        />
        {edit.provenance && (
          <small className="muted">
            {edit.provenance} · 编辑保存在 NEXUS，不改原仓库
          </small>
        )}
        <textarea
          className="note-body"
          aria-label="笔记正文"
          placeholder="记点什么，支持 Markdown…"
          value={edit.content}
          maxLength={300000}
          onChange={(event) =>
            setEdit({ ...edit, content: event.target.value })
          }
        />
        {!edit.readOnlySource && (
          <button
            className="danger text-button"
            onClick={() => {
              if (
                confirm("删除这篇笔记？同步后其他设备也会删除它的 NEXUS 副本。")
              )
                void action(async () => {
                  await mobileStore.put(
                    "note",
                    edit.id,
                    null,
                    true,
                    base.current,
                  );
                  setEdit(null);
                });
            }}
          >
            <Trash2 size={16} />
            删除笔记
          </button>
        )}
      </section>
    );
  return (
    <section className="page">
      <div className="page-tools">
        <div>
          <h1>笔记</h1>
        </div>
        <button
          className="icon solid"
          aria-label="新建笔记"
          onClick={() => {
            base.current = "null";
            setEdit({
              id: crypto.randomUUID(),
              title: "",
              content: "",
              updatedAt: new Date().toISOString(),
            });
          }}
        >
          <Plus />
        </button>
      </div>
      <label className="search">
        <Search size={18} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索笔记"
          aria-label="搜索笔记"
        />
      </label>
      {notes.length ? (
        <div className="note-list">
          {notes.map((note) => (
            <button
              className="note-row"
              key={note.id}
              onClick={() => {
                base.current = canonical(
                  mobileStore
                    .snapshot()
                    .records.find(
                      (record) =>
                        record.kind === "note" && record.id === note.id,
                    )?.clock,
                );
                setEdit(note);
              }}
            >
              <span className="file-icon">
                <FileText size={20} />
              </span>
              <span>
                <strong>{note.title}</strong>
                <p>
                  {note.content.replace(/[#*`>]/g, "").slice(0, 110) ||
                    "空白笔记"}
                </p>
                <small>
                  {new Date(note.updatedAt).toLocaleDateString("zh-CN")}
                  {note.provenance ? " · 同步副本" : ""}
                </small>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <Empty title={query ? "没有找到笔记" : "暂无笔记"}>
          {query ? "换个词试试。" : "点右上角开始记录，也可以从电脑同步。"}
        </Empty>
      )}
    </section>
  );
}
