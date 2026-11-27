import { useEffect, useRef, useState } from "react";
import { Pin, PinOff, X } from "lucide-react";
import "./quick-capture.css";

export function QuickCapture() {
  const capture = window.nexusQuickCapture;
  const input = useRef<HTMLTextAreaElement>(null);
  const saving = useRef(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pinned, setPinned] = useState(false);
  const [vault, setVault] = useState<string>();

  useEffect(() => {
    function refresh() {
      input.current?.focus({ preventScroll: true });
      void capture?.snapshot().then(state => {
        setPinned(state.pinned);
        setVault(state.vaultName);
      }).catch(() => undefined);
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [capture]);

  async function save() {
    if (!capture || saving.current || !text.trim()) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await capture.save(text);
      setText("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "保存失败，请重试。");
      return;
    } finally {
      saving.current = false;
      setBusy(false);
    }
    await capture.hide();
  }

  return <form className="quick-capture-window" aria-label="速记" onSubmit={event => { event.preventDefault(); void save(); }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") { event.preventDefault(); void capture?.hide(); }
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save(); }
    }}>
    <header className="quick-capture-header">
      <h1>速记</h1>
      <button type="button" title={pinned ? "取消置顶" : "保持置顶"} aria-label="保持置顶" aria-pressed={pinned}
        onClick={() => void capture?.setPinned(!pinned).then(setPinned).catch(() => setError("无法切换置顶。"))}>
        {pinned ? <PinOff size={15} /> : <Pin size={15} />}
      </button>
      <button type="button" aria-label="关闭速记" title="关闭（Esc）" onClick={() => void capture?.hide()}><X size={17} /></button>
    </header>
    <textarea ref={input} aria-label="速记内容" placeholder="记点什么…" value={text} maxLength={8000} readOnly={busy}
      onChange={event => { setText(event.target.value); setError(""); }} />
    <footer>
      <span title={vault ? `${vault}/NEXUS Inbox.md` : "NEXUS Inbox.md"}>{vault ? `${vault} · ` : ""}NEXUS Inbox.md</span>
      <button type="submit" title="保存（Ctrl + Enter）" disabled={!text.trim() || busy}>{busy ? "保存中…" : "保存"}</button>
    </footer>
    {error && <p role="alert">{error}</p>}
  </form>;
}
