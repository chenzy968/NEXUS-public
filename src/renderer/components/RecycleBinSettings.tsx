import { useEffect, useState } from "react";
import { ArchiveRestore } from "lucide-react";
import { recycleRetentionDays, type RecycleItem } from "../../shared/recycle-bin";

const date = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric" });

export function RecycleBinSettings() {
  const [items, setItems] = useState<RecycleItem[] | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void window.nexus?.recycleBin.list().then(value => { if (active) setItems(value); }).catch(() => { if (active) setError("无法读取回收站。"); });
    return () => { active = false; };
  }, []);
  async function restore(item: RecycleItem) {
    if (!window.nexus || restoring) return;
    setRestoring(item.id);
    setError(""); setStatus("");
    try {
      setItems(await window.nexus.recycleBin.restore(item.id));
      setStatus(`已恢复「${item.title}」`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "恢复失败，请重试。");
      void window.nexus.recycleBin.list().then(setItems).catch(() => undefined);
    } finally { setRestoring(null); }
  }
  return <div className="recycle-settings">
    <p>手动删除的日程和笔记会保留 {recycleRetentionDays} 天。</p>
    {!items && !error && <p role="status">正在读取…</p>}
    {items?.length === 0 && <p>回收站是空的</p>}
    {items?.length ? <ul>{items.map(item => <li key={item.id}>
      <div>
        <strong>{item.title}</strong>
        <small>{item.kind === "schedule" ? `日程${item.detail ? ` · ${date.format(new Date(item.detail))}` : ""}` : item.detail ?? "笔记"} · {date.format(new Date(item.expiresAt))} 到期</small>
      </div>
      <button type="button" className="plugin-secondary-button" aria-label={`恢复${item.title}`} disabled={!!restoring} onClick={() => void restore(item)}><ArchiveRestore size={14} />{restoring === item.id ? "恢复中…" : "恢复"}</button>
    </li>)}</ul> : null}
    {status && <p role="status">{status}</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </div>;
}
