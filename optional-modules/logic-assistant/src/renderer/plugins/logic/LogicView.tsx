import {
  Activity,
  AlertTriangle,
  Code2,
  DoorClosed,
  DoorOpen,
  ExternalLink,
  LayoutTemplate,
  MessageCircle,
  Play,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Volume2,
  VolumeX
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent
} from "react";
import type { LogicActionResult, LogicTruth } from "../../../shared/logic";
import { useNexusData } from "../../lib/NexusDataContext";

interface LogicViewProps {
  onPlaceWidget: (widgetId: string) => boolean;
}

export function LogicView({ onPlaceWidget }: LogicViewProps) {
  const {
    logicStatus,
    logicSnapshot,
    logicMessages,
    chatWithLogic,
    startLogicService,
    setLogicQuiet,
    stopLogicAssistant,
    requestLogicAway,
    returnFromLogicAway,
    refreshLogic,
    refreshLogicTruth,
    openLogicPanel,
    saveLogicRoot
  } = useNexusData();
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [starting, setStarting] = useState(false);
  const [quietBusy, setQuietBusy] = useState(false);
  const [truth, setTruth] = useState<LogicTruth | null>(null);
  const [truthLoading, setTruthLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [awayReason, setAwayReason] = useState("");
  const [rootPath, setRootPath] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const state = logicSnapshot?.state;
  const connected = Boolean(logicStatus?.connected);
  const visibleMessages = logicMessages.slice(-80);
  const lastMessageId = visibleMessages.at(-1)?.id ?? 0;

  useEffect(() => {
    setRootPath(logicStatus?.rootPath ?? "");
  }, [logicStatus?.rootPath]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [lastMessageId, sending]);

  useEffect(() => {
    if (!connected) {
      setTruth(null);
      return;
    }
    let cancelled = false;
    setTruthLoading(true);
    void refreshLogicTruth()
      .then((value) => {
        if (!cancelled) setTruth(value);
      })
      .finally(() => {
        if (!cancelled) setTruthLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [connected, lastMessageId, refreshLogicTruth]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function reportResult(result: LogicActionResult, successText: string) {
    if (result.ok) setNotice(successText);
    else setNotice(result.error ?? "操作失败。");
  }

  async function startService() {
    setStarting(true);
    try {
      await startLogicService();
      setNotice("编程助手后台已连接。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "后台启动失败。");
    } finally {
      setStarting(false);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = prompt.trim();
    if (!text || sending) return;
    setPrompt("");
    setSending(true);
    try {
      const result = await chatWithLogic(text);
      if (!result.ok) setNotice(result.error ?? "发送失败。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "发送失败。");
    } finally {
      setSending(false);
    }
  }

  async function toggleQuiet() {
    if (!state) return;
    setQuietBusy(true);
    try {
      const result = await setLogicQuiet(Boolean(state.proactive));
      reportResult(result, state.proactive ? "已切换为静默。" : "已恢复主动提醒。");
    } finally {
      setQuietBusy(false);
    }
  }

  async function requestAwayOrReturn() {
    if (state?.away) {
      reportResult(await returnFromLogicAway(), "已登记返回。");
      return;
    }
    reportResult(await requestLogicAway(awayReason), "离开申请已提交。");
    setAwayReason("");
  }

  async function emergencyStop() {
    const result = await stopLogicAssistant();
    reportResult(result, "已归零。");
    setSending(false);
  }

  async function refreshAll() {
    await refreshLogic();
    setTruth(await refreshLogicTruth());
    setNotice("状态已刷新。");
  }

  async function saveRootPath() {
    try {
      await saveLogicRoot(rootPath);
      setNotice("路径已保存，下次启动生效。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "路径保存失败。");
    }
  }

  return (
    <main className="plugin-page logic-page">
      <header className="plugin-page-header">
        <div>
          <span className="plugin-eyebrow">
            <Code2 size={13} />
            PROJECT COMPANION
          </span>
          <h1>编程助手</h1>
        </div>
        <div className="logic-header-actions">
          <button
            type="button"
            className="plugin-secondary-button"
            onClick={() => {
              if (onPlaceWidget("logic-assistant.companion")) {
                setNotice("编程助手已加入展开态画布。");
              }
            }}
          >
            <LayoutTemplate size={14} />
            加入灵动岛
          </button>
          <button
            type="button"
            className="plugin-secondary-button"
            disabled={!connected}
            onClick={() => void openLogicPanel().catch((error) => setNotice(error.message))}
          >
            <ExternalLink size={14} />
            原面板
          </button>
          <button
            type="button"
            className="plugin-secondary-button"
            onClick={() => void refreshAll()}
          >
            <RefreshCw size={14} />
            刷新
          </button>
        </div>
      </header>

      <section className={`logic-service-banner ${connected ? "is-online" : "is-offline"}`}>
        <span className="logic-service-signal"><i /></span>
        <div>
          <strong>{connected ? "本地后台已连接" : "后台未连接"}</strong>
          <p>
            {connected
              ? `${logicStatus?.managed ? "由 NEXUS 管理" : "检测到已运行实例"} · 127.0.0.1:${logicStatus?.port} · ${state?.backend || "未知后端"}`
              : logicStatus?.lastError ||
                "启动后会复用原工程的数据与配置，不会创建第二套记忆。"}
          </p>
        </div>
        {connected ? (
          <div className="logic-service-chips">
            <span><i />{state?.proactive ? "主动提醒" : "静默"}</span>
            <span>{state?.hotkey || "急停未配置"}</span>
          </div>
        ) : (
          <button
            type="button"
            className="plugin-primary-button"
            disabled={starting}
            onClick={() => void startService()}
          >
            <Play size={14} />
            {starting ? "正在启动…" : "启动后台"}
          </button>
        )}
      </section>

      <div className="logic-workspace">
        <section className="logic-chat-panel">
          <div className="logic-panel-heading">
            <div>
              <MessageCircle size={14} />
              <span>对话流</span>
            </div>
            <small>{visibleMessages.length} 条本地上下文</small>
          </div>

          <div className="logic-message-list">
            {visibleMessages.length === 0 ? (
              <div className="logic-chat-empty">
                <Code2 size={24} />
                <strong>{connected ? "她在等你说第一句话。" : "连接后继续原来的关系。"}</strong>
                <span>
                  消息仅保存在原工程的内存面板；状态、记忆和审计仍写入原 data 目录。
                </span>
              </div>
            ) : (
              visibleMessages.map((message) => (
                <article
                  key={`${message.id}-${message.ts}`}
                  className={`logic-message logic-message--${message.who}`}
                >
                  <span className="logic-message-role">
                    {message.who === "logic" ? "逻辑" : message.who === "you" ? "你" : "系统"}
                    <time>{message.time}</time>
                  </span>
                  <p>{message.text}</p>
                  {message.exec ? (
                    <small className={`logic-exec logic-exec--${message.exec_kind || "notice"}`}>
                      {message.exec}
                    </small>
                  ) : null}
                </article>
              ))
            )}
            {sending ? (
              <article className="logic-message logic-message--logic logic-message--typing">
                <span className="logic-message-role">逻辑</span>
                <p><i /><i /><i /></p>
              </article>
            ) : null}
            <div ref={messagesEndRef} />
          </div>

          <form className="logic-composer" onSubmit={(event) => void send(event)}>
            <textarea
              value={prompt}
              disabled={!connected || sending}
              placeholder={connected ? "跟她说点什么…  Enter 发送，Shift + Enter 换行" : "请先启动本地后台"}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button
              type="submit"
              className="logic-send-button"
              disabled={!connected || sending || !prompt.trim()}
              aria-label="发送"
            >
              <Send size={15} />
            </button>
          </form>
        </section>

        <aside className="logic-side-panel">
          <section className="logic-card logic-now-card">
            <div className="logic-card-heading">
              <span>当前状态</span>
              <Activity size={14} />
            </div>
            <div className="logic-state-title">
              <span className={state?.attitude && state.attitude >= 2 ? "is-warm" : ""}>
                {state?.attitude_name || (connected ? "读取中" : "未连接")}
              </span>
              <strong>{state?.address || "—"}</strong>
            </div>
            <p>{state?.attitude_reason || "没有新的状态说明。"}</p>
            <div className="logic-state-grid">
              <div><span>关系</span><strong>{state?.affinity ?? "—"}</strong></div>
              <div><span>心情</span><strong>{state?.mood_word || "—"}</strong></div>
              <div><span>今日</span><strong>{state ? `${state.budget_used}/${state.budget_total}` : "—"}</strong></div>
              <div><span>设备</span><strong>{state?.physical ? "已连接" : "模拟器"}</strong></div>
            </div>
          </section>

          <section className="logic-card">
            <div className="logic-card-heading">
              <span>快捷控制</span>
              <ShieldCheck size={14} />
            </div>
            <div className="logic-control-grid">
              <button
                type="button"
                disabled={!connected || quietBusy}
                onClick={() => void toggleQuiet()}
              >
                {state?.proactive ? <VolumeX size={14} /> : <Volume2 size={14} />}
                {state?.proactive ? "静默" : "恢复"}
              </button>
              <button
                type="button"
                disabled={!connected}
                onClick={() => void requestAwayOrReturn()}
              >
                {state?.away ? <DoorOpen size={14} /> : <DoorClosed size={14} />}
                {state?.away ? "我回来了" : "申请离开"}
              </button>
            </div>
            {!state?.away ? (
              <div className="logic-away-row">
                <input
                  value={awayReason}
                  disabled={!connected}
                  placeholder="离开理由，可带分钟数"
                  maxLength={500}
                  onChange={(event) => setAwayReason(event.target.value)}
                />
              </div>
            ) : (
              <p className="logic-away-note">
                已离开：{state.away_reason || "未填写"} · 剩余 {Math.max(0, state.away_left)} 分钟
              </p>
            )}
            <button
              type="button"
              className="logic-emergency-button"
              disabled={!connected}
              onClick={() => void emergencyStop()}
            >
              <AlertTriangle size={14} />
              立即归零
            </button>
          </section>

          <section className="logic-card logic-truth-card">
            <div className="logic-card-heading">
              <span>真实状态与审计</span>
              {truthLoading ? <RefreshCw size={13} className="is-spinning" /> : <ShieldCheck size={14} />}
            </div>
            {truth ? (
              <>
                <div className="logic-truth-strip">
                  <span>L1 强度 <b>{truth.fuse[0]}</b></span>
                  <span>软上限 <b>{truth.soft[0]}</b></span>
                  <span>撬锁 <b>{truth.picklock_used}/{truth.picklock_quota}</b></span>
                </div>
                <div className="logic-audit-list">
                  {truth.log.slice(-8).reverse().map((entry, index) => (
                    <div key={`${entry.time}-${entry.action}-${index}`}>
                      <time>{entry.time}</time>
                      <strong>{entry.action}</strong>
                      <span>{entry.detail || "—"}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="logic-card-empty">连接后台后显示只追加的审计记录。</p>
            )}
          </section>

          <section className="logic-card logic-source-card">
            <div className="logic-card-heading">
              <span>本地工程</span>
              <Code2 size={14} />
            </div>
            <input
              value={rootPath}
              onChange={(event) => setRootPath(event.target.value)}
              spellCheck={false}
            />
            <button type="button" onClick={() => void saveRootPath()}>
              <Save size={13} />
              保存路径
            </button>
          </section>
        </aside>
      </div>

      {notice ? <div className="logic-notice" role="status">{notice}</div> : null}
    </main>
  );
}
