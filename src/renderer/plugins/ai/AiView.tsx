import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  History,
  LoaderCircle,
  Mic,
  PanelRightOpen,
  PenLine,
  Plus,
  RotateCcw,
  Send,
  Square,
  Timer,
  UserRound,
  X,
} from "lucide-react";
import type { AiChatResult, AiMessage } from "../../../shared/domain";
import type { ConversationSummary, ConversationTurn } from "../../../shared/conversation-memory";
import type { StudioView } from "../../../shared/bridge";
import type { VoiceShortcutState } from "../../../shared/voice-shortcut";
import { useNexusData } from "../../lib/NexusDataContext";
import { useFocus } from "../../lib/FocusContext";
import { useVoiceRecorder } from "./useVoiceRecorder";
import { NewsResults } from "./NewsResults";
import { HomeGreeting } from "./HomeGreeting";
import type { AssistantActivity } from "./AssistantRing";
import { AssistantMascot, type MoveMascot } from "./AssistantMascot";
import { useConversationAnchor } from "./useConversationAnchor";
import "./ai.css";

interface Message extends AiMessage {
  result?: AiChatResult;
  applied?: boolean;
  at?: string;
}
const sessionMessages: Record<"main" | "side", Message[]> = { main: [], side: [] };
const sessionIds: Partial<Record<"main" | "side", string>> = {};
const restoredMessages = (turns: ConversationTurn[]): Message[] => turns.flatMap(turn => [
  { role: "user", content: turn.user, at: turn.at }, { role: "assistant", content: turn.assistant, at: turn.at },
]);
const temporaryChatTimeout = 30_000;
const receiveDuration = 260;
const completionDuration = 780;

function OverlayFocusButton({ onOpen, onError }: { onOpen(): void; onError(message: string): void }) {
  const { snapshot, busy, command, error } = useFocus();
  const session = snapshot?.session;
  const label = session ? "查看专注" : "开始专注";
  const title = session ? label : snapshot ? `${label}（${snapshot.settings.focusMinutes} 分钟）` : error || label;

  return <button type="button" aria-label={label} title={title} disabled={!snapshot || busy}
    data-focus-running={session?.status === "running" || undefined}
    onClick={() => {
      if (session) onOpen();
      else void command({ type: "start" }).catch(cause => onError(cause instanceof Error ? cause.message : "启动专注失败，请重试。"));
    }}><Timer size={15} /></button>;
}

export function AiView({
  active,
  selected,
  voiceShortcut,
  voiceRequest,
  instance = "main",
  overlayStatus,
  onNavigate,
  onOpenNote,
  onQuote,
  onResult,
}: {
  active: boolean;
  selected: boolean;
  voiceShortcut: VoiceShortcutState | null;
  voiceRequest: number;
  instance?: "main" | "side" | "overlay";
  overlayStatus?: { label: string; title?: string; view: StudioView };
  onNavigate(view: StudioView | "settings"): void;
  onOpenNote?(id: string): void;
  onQuote?(quote: string): void;
  onResult?(result: AiChatResult): void;
}) {
  const inOverlay = instance === "overlay";
  const { chatWithAi } = useNexusData();
  const [messages, setMessages] = useState<Message[]>(() => instance === "overlay" ? [] : sessionMessages[instance]),
    [prompt, setPrompt] = useState(""),
    [sending, setSending] = useState(false),
    [activity, setActivity] = useState<AssistantActivity>("idle"),
    [error, setError] = useState("");
  const [historyReady, setHistoryReady] = useState(instance !== "main");
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null);
  const [historyBefore, setHistoryBefore] = useState<number | null>(null);
  const conversationId = useRef(instance === "overlay" ? undefined : sessionIds[instance]);
  const [promoting, setPromoting] = useState(false);
  const log = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null),
    handledVoiceRequest = useRef(0),
    sendLock = useRef(false),
    mounted = useRef(true);
  const activityTimer = useRef<number | undefined>(undefined);
  const chatGeneration = useRef(0);
  const expiresAt = useRef(0);
  const promotionId = useRef<string | undefined>(undefined);
  const promotionLock = useRef(false);
  const receivedAt = useRef(0);
  const activeRef = useRef(active);
  const moveMascot = useRef<MoveMascot>(null);
  const { quote, stickToEnd, refresh } = useConversationAnchor(log, moveMascot, active, sending || activity !== "idle");
  activeRef.current = active;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(activityTimer.current);
    };
  }, []);
  useEffect(() => {
    if (instance !== "overlay") sessionMessages[instance] = messages;
  }, [instance, messages]);
  useEffect(() => {
    const ai = window.nexus?.ai;
    if (instance !== "main" || !ai) { setHistoryReady(true); return; }
    let alive = true;
    const takePromotion = () => void ai.takePromotedConversation().then(id => {
      if (alive && id) void openConversation(id);
    }).catch(() => { if (alive) setError("转入的聊天记录暂时无法打开。"); });
    const unsubscribe = ai.onPromotedChat(takePromotion);
    takePromotion();
    setHistoryReady(true);
    return () => { alive = false; unsubscribe(); };
  }, [instance]);
  useEffect(() => {
    if (inOverlay && active) input.current?.focus({ preventScroll: true });
  }, [inOverlay, active]);
  useLayoutEffect(() => {
    if (!active || !log.current) return;
    if (stickToEnd.current) log.current.scrollTop = log.current.scrollHeight;
    refresh.current?.();
  }, [active, messages, sending, activity, refresh, stickToEnd]);

  function openFollowUp() {
    if (!quote) return;
    onQuote?.(quote);
    window.getSelection()?.removeAllRanges();
  }

  async function openConversation(id?: string) {
    const ai = window.nexus?.ai;
    if (instance !== "main" || !ai) return;
    const generation = ++chatGeneration.current;
    sendLock.current = false;
    window.clearTimeout(activityTimer.current);
    setSending(false);
    setActivity("idle");
    setError("");
    setConversations(null);
    setHistoryReady(false);
    try {
      const history = id ? await ai.conversation(id) : { turns: [], before: null };
      if (!mounted.current || generation !== chatGeneration.current) return;
      conversationId.current = sessionIds.main = id;
      stickToEnd.current = true;
      setHistoryBefore(history.before);
      setMessages(restoredMessages(history.turns));
      setPrompt("");
    } catch {
      if (generation === chatGeneration.current) setError("聊天记录暂时无法打开。");
    } finally {
      if (generation === chatGeneration.current) setHistoryReady(true);
    }
  }

  async function openHistory() {
    if (conversations) { setConversations(null); return; }
    try { setConversations(await window.nexus!.ai.conversations()); }
    catch { setError("聊天记录暂时无法读取。"); }
  }

  async function loadEarlier() {
    const id = conversationId.current, before = historyBefore;
    if (!id || before === null) return;
    const generation = chatGeneration.current;
    try {
      const page = await window.nexus!.ai.conversation(id, before);
      if (generation !== chatGeneration.current) return;
      stickToEnd.current = false;
      setMessages(previous => [...restoredMessages(page.turns), ...previous]);
      setHistoryBefore(page.before);
    } catch { setError("较早的聊天记录暂时无法读取。"); }
  }

  function startActivity() {
    window.clearTimeout(activityTimer.current);
    receivedAt.current = performance.now();
    setActivity("received");
    activityTimer.current = window.setTimeout(() => setActivity("working"), receiveDuration);
  }

  function finishActivity(completed: boolean) {
    window.clearTimeout(activityTimer.current);
    if (!completed) {
      setActivity("idle");
      return;
    }
    const celebrate = () => {
      setActivity("complete");
      activityTimer.current = window.setTimeout(() => setActivity("idle"), completionDuration);
    };
    const remaining = receiveDuration - (performance.now() - receivedAt.current);
    if (remaining > 0) activityTimer.current = window.setTimeout(celebrate, remaining);
    else celebrate();
  }

  async function send(text = prompt) {
    const content = text.trim();
    if (!content || sendLock.current || promotionLock.current || !historyReady) return;
    const generation = chatGeneration.current;
    const isCurrent = () => mounted.current && generation === chatGeneration.current;
    sendLock.current = true;
    setSending(true);
    startActivity();
    setError("");
    const question: Message = { role: "user", content, at: new Date().toISOString() };
    const next = [...messages, question];
    stickToEnd.current = true;
    setMessages(next);
    setPrompt("");
    let completed = false;
    try {
      const request = {
        messages: next
          .slice(-24)
          .map(({ role, content }) => ({ role, content })),
        ...(instance !== "overlay" && { session: {
          conversationId: conversationId.current ??= sessionIds[instance] = crypto.randomUUID(),
          turnId: crypto.randomUUID(),
        } }),
      };
      const result = await (inOverlay && window.nexus ? window.nexus.ai.chat(request) : chatWithAi(request));
      if (!isCurrent()) return;
      if (result.ok) {
        if (activeRef.current) onResult?.(result);
        completed = !result.error && !result.proposals?.length;
        const reply: Message = { role: "assistant", content: result.text || "已处理。", result, at: new Date().toISOString() };
        setMessages(previous => previous.flatMap(message => message === question ? [message, reply] : [message]));
        if (result.navigation && activeRef.current) onNavigate(result.navigation);
        if (result.error) setError(result.error);
      } else {
        setError(result.error ?? "请求失败，请重试。");
        setPrompt(content);
        if (inOverlay) setMessages(previous => previous.filter(message => message !== question));
      }
    } catch (cause) {
      if (isCurrent()) {
        setError(cause instanceof Error ? cause.message : "请求失败。");
        setPrompt(content);
        if (inOverlay) setMessages(previous => previous.filter(message => message !== question));
      }
    } finally {
      if (isCurrent()) {
        sendLock.current = false;
        setSending(false);
        finishActivity(completed);
      }
    }
  }
  const voice = useVoiceRecorder((text) => {
    if (!inOverlay && voiceShortcut?.autoSend && !sendLock.current && !prompt.trim()) void send(text);
    else setPrompt((previous) => (previous ? `${previous}\n${text}` : text));
  }, voiceShortcut?.deviceId);
  const { stop: stopVoice, clearError: clearVoiceError } = voice;
  const resetTemporaryChat = useCallback(() => {
    chatGeneration.current++;
    promotionId.current = undefined;
    sendLock.current = false;
    window.clearTimeout(activityTimer.current);
    void stopVoice(true);
    clearVoiceError();
    setMessages([]);
    setPrompt("");
    setError("");
    setSending(false);
    setActivity("idle");
    stickToEnd.current = true;
  }, [stopVoice, clearVoiceError, stickToEnd]);

  useLayoutEffect(() => {
    if (!inOverlay) return;
    if (active) {
      if (expiresAt.current && Date.now() >= expiresAt.current) resetTemporaryChat();
      expiresAt.current = 0;
      return;
    }
    expiresAt.current = Date.now() + temporaryChatTimeout;
    const timeout = window.setTimeout(() => {
      expiresAt.current = 0;
      resetTemporaryChat();
    }, temporaryChatTimeout);
    return () => window.clearTimeout(timeout);
  }, [active, inOverlay, resetTemporaryChat]);

  async function openAssistant() {
    if (!window.nexus || sendLock.current || promotionLock.current) return;
    if (!messages.length) { onNavigate("ai"); return; }
    promotionLock.current = true;
    setPromoting(true);
    setError("");
    try {
      await window.nexus.overlay.promoteChat({
        id: promotionId.current ??= crypto.randomUUID(),
        messages: messages.map(({ role, content, at }) => ({ role, content, at })),
      });
      resetTemporaryChat();
    } catch {
      setError("未能转入聊天记录，请重试。");
    } finally {
      promotionLock.current = false;
      setPromoting(false);
    }
  }
  function toggleVoice() {
    if (!active || sendLock.current || voice.state === "transcribing") return;
    input.current?.focus({ preventScroll: true });
    if (voice.state === "recording") void voice.stop();
    else if (voice.state === "starting") void voice.stop(true);
    else void voice.start();
  }
  useEffect(() => {
    if (!active || voiceRequest === handledVoiceRequest.current) return;
    handledVoiceRequest.current = voiceRequest;
    toggleVoice();
  }, [active, voiceRequest]);
  useEffect(() => { if (!active) void voice.stop(true); }, [active, voice.stop]);
  async function apply(index: number) {
    if (sendLock.current || promotionLock.current) return;
    const message = messages[index];
    if (!message.result?.proposalId || message.applied) return;
    const generation = chatGeneration.current;
    const isCurrent = () => mounted.current && generation === chatGeneration.current;
    sendLock.current = true;
    setSending(true);
    startActivity();
    setError("");
    let completed = false;
    try {
      const result = await window.nexus!.ai.applyProposal(
        message.result.proposalId,
      );
      if (!isCurrent()) return;
      if (result.ok && activeRef.current) onResult?.(result);
      completed = result.ok && !result.error;
      setMessages((previous) =>
        previous
          .map((value, i) =>
            i === index ? { ...value, applied: true } : value,
          )
          .concat({
            role: "assistant",
            content: result.text || result.error || "没有执行操作。",
            result,
          }),
      );
      if (result.navigation && activeRef.current) onNavigate(result.navigation);
      if (result.error) setError(result.error);
    } catch (cause) {
      if (isCurrent()) setError(String(cause));
    } finally {
      if (isCurrent()) {
        sendLock.current = false;
        setSending(false);
        finishActivity(completed);
      }
    }
  }
  const recording = voice.state === "recording";
  const recordingLabel = recording ? "停止录音" : voice.state === "starting" ? "取消启动录音" : voice.state === "transcribing" ? "正在识别" : "快速录音";
  return (
    <main className={`plugin-page ai-hub-page${instance === "main" ? "" : ` ai-hub-page--${instance}`}`} aria-label={inOverlay ? "快捷对话" : instance === "side" ? "侧栏 AI" : "AI 助手"} data-work-source={instance}>
      {instance === "main" && window.nexus && <div className="ai-history-tools">
        <button type="button" className="icon-button" aria-label="历史对话" title="历史对话" aria-expanded={!!conversations} disabled={sending || !historyReady} onClick={() => void openHistory()}><History size={17} /></button>
        <button type="button" className="icon-button" aria-label="新对话" title="新对话" disabled={sending || !historyReady} onClick={() => void openConversation()}><Plus size={17} /></button>
        {conversations && <section className="ai-history-menu" aria-label="历史对话" onKeyDown={event => { if (event.key === "Escape") setConversations(null); }}>
          {conversations.length ? conversations.map(chat => <button type="button" key={chat.id} onClick={() => void openConversation(chat.id)}><span>{chat.title}</span><small>{chat.source === "android" ? "安卓" : chat.source === "island" ? "灵动岛" : "电脑"}</small></button>) : <p>还没有聊天记录</p>}
        </section>}
      </div>}
      {inOverlay && <header className="assistant-chat-header">
        {overlayStatus ? <button type="button" className="assistant-chat-status" title={overlayStatus.title} onClick={() => onNavigate(overlayStatus.view)}>{overlayStatus.label}</button> : <span>对话</span>}
        <div className="assistant-chat-tools">
          <button type="button" aria-label="重置聊天" title="重置聊天" disabled={promoting} onClick={resetTemporaryChat}><RotateCcw size={15} /></button>
          <button type="button" aria-label="速记" title="速记" onClick={() => void window.nexus?.overlay.openQuickCapture()}><PenLine size={15} /></button>
          <button type="button" aria-label={recordingLabel} title={recordingLabel} data-recording={recording || undefined}
            disabled={sending || voice.state === "transcribing"} onClick={toggleVoice}>
            {recording ? <Square size={13} /> : voice.state !== "idle" ? <LoaderCircle size={15} className="is-spinning" /> : <Mic size={15} />}
          </button>
          <OverlayFocusButton onOpen={() => onNavigate("focus")} onError={setError} />
          <button type="button" aria-label="打开助手" title={messages.length ? "转入主页面聊天" : "打开助手"}
            disabled={sending || promoting} onClick={() => void openAssistant()}><ArrowUpRight size={16} /></button>
        </div>
      </header>}
      {instance === "main" && <AssistantMascot activity={activity} active={active} moveRef={moveMascot} hasQuote={Boolean(quote)}
        onClick={quote ? openFollowUp : () => input.current?.focus({ preventScroll: true })} />}
      <div className="ai-chat-layout">
        <section className="ai-unified-chat">
          {historyReady && !messages.length && instance === "main" && <HomeGreeting selected={selected} />}
          <div
            className="ai-message-list"
            ref={log}
            role="log"
            aria-label="AI 对话"
            aria-live="polite"
          >
            {historyBefore !== null && <button type="button" className="ai-text-button ai-history-earlier" onClick={() => void loadEarlier()}>查看更早的消息</button>}
            {inOverlay && !messages.length && !error && !voice.error && voice.state === "idle" && <p className="assistant-chat-empty">想聊点什么？</p>}
            {messages.map((message, index) => (
              <article
                className={`ai-message ai-message--${message.role}`}
                data-mascot-reply={message.role === "assistant" && index === messages.length - 1 ? "current" : undefined}
                key={index}
              >
                {!inOverlay && (message.role === "user"
                  ? <span className="ai-message-avatar" role="img" aria-label="你"><UserRound size={16} aria-hidden="true" /></span>
                  : <span className="ai-message-role">NEXUS</span>)}
                {message.content !==
                message.result?.receipts
                  ?.map((value) => value.label)
                  .join("\n") ? (
                  <p>{message.content}</p>
                ) : null}
                {message.result?.news ? <NewsResults result={message.result.news}/> : null}
                {message.result?.receipts?.length ? (
                  <div className="ai-operation-receipts">
                    {message.result.receipts.map((receipt, i) => (
                      <span key={i}>
                        <Check size={12} />
                        {receipt.label}
                      </span>
                    ))}
                  </div>
                ) : null}
                {message.result?.proposals?.length && !message.applied ? (
                  <div className="ai-proposal">
                    <strong>待确认</strong>
                    {message.result.proposals.map((label, i) => (
                      <details key={i} open>
                        <summary>{label}</summary>
                        <pre>{message.result?.proposalDetails?.[i]}</pre>
                      </details>
                    ))}
                    <div>
                      <button
                        className="plugin-secondary-button"
                        disabled={sending}
                        onClick={() => void apply(index)}
                      >
                        执行以上操作
                      </button>
                      <button
                        className="ai-text-button"
                        onClick={() =>
                          setMessages((previous) =>
                            previous.map((value, i) =>
                              i === index ? { ...value, applied: true } : value,
                            ),
                          )
                        }
                      >
                        忽略
                      </button>
                    </div>
                  </div>
                ) : null}
                {message.result?.sources?.length && onOpenNote ? (
                  <details className="ai-retrieval-sources">
                    <summary>
                      参考了 {message.result.sources.length} 篇笔记
                    </summary>
                    {message.result.sources.map((source) => (
                      <button
                        key={source.id}
                        onClick={() => onOpenNote(source.id)}
                      >
                        {source.title}
                        <small>
                          {source.hops ? `关联 ${source.hops} 层` : "直接相关"}
                        </small>
                      </button>
                    ))}
                  </details>
                ) : null}
              </article>
            ))}
            {sending ? (
              <div className="ai-thinking" data-mascot-reply="pending">
                正在处理
              </div>
            ) : null}
            {inOverlay && voice.state !== "idle" && <p className="assistant-chat-voice" role="status">{recording ? "录音中" : voice.state === "starting" ? "正在开启麦克风…" : "正在识别语音…"}</p>}
            {error || voice.error ? (
              <p className="form-error" role="alert">
                {error || voice.error}
              </p>
            ) : null}
          </div>
          <div className="ai-composer">
            <textarea
              ref={input}
              rows={1}
              aria-label={instance === "side" ? "对侧栏 AI 说" : "对 AI 说"}
              value={prompt}
              maxLength={20000}
              placeholder={inOverlay ? "发消息…" : instance === "side" ? "给侧栏 AI 发消息…" : "安排日程、查新闻，或记下一件事…"}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  if (voice.state === "idle") void send();
                }
              }}
            />
            <div className="ai-composer-actions">
              {quote && onQuote && <button type="button" className="ai-mic-button ai-quote-action" onMouseDown={event => event.preventDefault()} onClick={openFollowUp}>
                <PanelRightOpen size={15} />侧栏追问
              </button>}
              {instance === "main" && <button
                type="button"
                className={`ai-mic-button ${voice.state === "recording" ? "is-recording" : ""}`}
                disabled={sending || voice.state === "transcribing"}
                aria-label={voice.state === "recording" ? "停止录音" : voice.state === "starting" ? "取消启动录音" : "语音输入"}
                title={voiceShortcut?.registered ? `语音输入（${voiceShortcut.accelerator}）` : undefined}
                onClick={toggleVoice}
              >
                {voice.state === "transcribing" || voice.state === "starting" ? (
                  <LoaderCircle size={16} className="is-spinning" />
                ) : voice.state === "recording" ? (
                  <Square size={14} />
                ) : (
                  <Mic size={16} />
                )}
                <span>
                  {voice.state === "recording"
                    ? "停止"
                    : voice.state === "transcribing"
                      ? "识别中"
                      : voice.state === "starting" ? "正在启动" : "说话"}
                </span>
              </button>}
              {!inOverlay && voice.state === "recording" ? (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="取消录音"
                  onClick={() => void voice.stop(true)}
                >
                  <X size={14} />
                </button>
              ) : null}
              <button
                type="button"
                className="plugin-primary-button"
                aria-label={inOverlay ? "发送" : undefined}
                disabled={!historyReady || sending || promoting || !prompt.trim() || voice.state !== "idle"}
                onClick={() => void send()}
              >
                {inOverlay ? <ArrowUp size={15} /> : <><Send size={14} />发送</>}
              </button>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
