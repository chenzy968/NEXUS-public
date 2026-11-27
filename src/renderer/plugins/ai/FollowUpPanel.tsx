import { useEffect, useRef, useState } from "react";
import { Send, X } from "lucide-react";
import type { AiMessage } from "../../../shared/domain";

export function FollowUpPanel({ quote, active, onClose }: { quote: string; active: boolean; onClose(): void }) {
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const pending = useRef(false);
  const conversation = useRef<string | undefined>(undefined);

  useEffect(() => { if (active) input.current?.focus({ preventScroll: true }); }, [active]);
  useEffect(() => end.current?.scrollIntoView({ block: "nearest" }), [messages, sending]);

  async function send() {
    const content = draft.trim();
    if (!content || pending.current || !window.nexus) return;
    pending.current = true;
    setSending(true);
    setError("");
    setDraft("");
    const next: AiMessage[] = [...messages, { role: "user", content }];
    setMessages(next);
    try {
      const result = await window.nexus.ai.followUp({ quote, messages: next.slice(-12),
        session: { conversationId: conversation.current ??= crypto.randomUUID(), turnId: crypto.randomUUID() } });
      if (!result.ok || !result.text) throw new Error(result.error ?? "没有收到回答，请重试。");
      setMessages([...next, { role: "assistant", content: result.text }]);
    } catch (cause) {
      setMessages(messages);
      setDraft(previous => previous || content);
      setError(cause instanceof Error ? cause.message : "追问失败，请重试。");
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  return (
    <aside className="ai-follow-up" aria-label="侧栏追问" onKeyDown={event => { if (event.key === "Escape") onClose(); }}>
      <header>
        <h2>侧栏追问</h2>
        <button type="button" className="icon-button" aria-label="关闭追问" onClick={onClose}><X size={16} /></button>
      </header>
      <blockquote tabIndex={0}>{quote}</blockquote>
      <div className="ai-follow-up-log" role="log" aria-label="追问对话">
        {messages.map((message, index) => <p key={index} data-role={message.role}>{message.content}</p>)}
        {sending && <p role="status">正在回答…</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div ref={end} />
      </div>
      <form onSubmit={event => { event.preventDefault(); void send(); }}>
        <textarea ref={input} aria-label="输入追问" placeholder="关于这段话，想问什么？" rows={2} maxLength={20000}
          value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }} />
        <button type="submit" className="icon-button" aria-label="发送追问" disabled={sending || !draft.trim()}><Send size={16} /></button>
      </form>
    </aside>
  );
}
