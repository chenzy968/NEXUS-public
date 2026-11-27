import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent
} from "react";
import {
  ArrowRight,
  Braces,
  CheckCircle2,
  CircleAlert,
  Code2,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  Plug,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  WandSparkles
} from "lucide-react";
import { auditForgeWidget } from "../../../shared/forge-audit";
import { inspectForgeSource } from "../../../shared/forge-input";
import type {
  ForgeConnection,
  ForgeGenerationResult,
  ForgePlugin
} from "../../../shared/forge";
import { useNexusData } from "../../lib/NexusDataContext";
import { ForgeLivePreview } from "./LivePreview";

interface ForgeMessage {
  role: "user" | "assistant";
  content: string;
}

const INITIAL_MESSAGES: ForgeMessage[] = [
  {
    role: "assistant",
    content:
      "粘贴接口文档，说明要显示的内容。"
  }
];

const STARTER_PROMPTS = [
  "显示接口状态和延迟",
  "显示 GitHub 仓库动态",
  "显示天气和温度"
];

function parseStringMap(value: string, label: string): Record<string, string> {
  if (!value.trim()) return {};
  const parsed = JSON.parse(value) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label}必须是 JSON 对象。`);
  }
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.some(([, entry]) => typeof entry !== "string")) {
    throw new Error(`${label}的所有值都必须是字符串。`);
  }
  return Object.fromEntries(entries as Array<[string, string]>);
}

function summarizeData(data: unknown): string {
  try {
    const text = JSON.stringify(data, null, 2);
    return text.length > 1200 ? `${text.slice(0, 1200)}…` : text;
  } catch {
    return String(data);
  }
}

export function ForgeView({
  onPlaceWidget, embedded = false
}: {
  embedded?: boolean;
  onPlaceWidget: (widgetId: string) => boolean;
}) {
  const { aiSettings, forgePlugins, refreshForgePlugins } = useNexusData();
  const [messages, setMessages] = useState<ForgeMessage[]>(INITIAL_MESSAGES);
  const [prompt, setPrompt] = useState("");
  const [apiDocs, setApiDocs] = useState("");
  const [generating, setGenerating] = useState(false);
  const [draft, setDraft] = useState<ForgePlugin | null>(null);
  const [plan, setPlan] = useState<string[]>([]);
  const [questions, setQuestions] = useState<string[]>([]);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [installing, setInstalling] = useState(false);
  const [activePluginId, setActivePluginId] = useState<string | null>(null);
  const [connection, setConnection] = useState<ForgeConnection | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [authType, setAuthType] = useState<ForgeConnection["authType"]>("bearer");
  const [authHeader, setAuthHeader] = useState("Authorization");
  const [authQueryParameter, setAuthQueryParameter] = useState("api_key");
  const [apiKey, setApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [variablesText, setVariablesText] = useState("{}");
  const [headersText, setHeadersText] = useState("{}");
  const [connectionBusy, setConnectionBusy] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [lastTestData, setLastTestData] = useState<unknown>(undefined);
  const [mappingWarnings, setMappingWarnings] = useState<string[]>([]);
  const [previewRefresh, setPreviewRefresh] = useState(0);
  const [calibrating, setCalibrating] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const activePlugin =
    forgePlugins.find((plugin) => plugin.id === activePluginId) ?? null;
  const installedDraft = draft
    ? forgePlugins.some((plugin) => plugin.id === draft.id)
    : false;
  const sourceInspection = useMemo(() => inspectForgeSource(apiDocs), [apiDocs]);
  const activePluginKey = activePlugin
    ? [
        activePlugin.id,
        activePlugin.version,
        activePlugin.api.defaultBaseUrl,
        activePlugin.api.authType,
        activePlugin.api.authHeader,
        activePlugin.api.authQueryParameter
      ].join("|")
    : null;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, generating, draft]);

  useEffect(() => {
    if (
      activePluginId &&
      !forgePlugins.some((plugin) => plugin.id === activePluginId)
    ) {
      setActivePluginId(null);
    }
    if (!activePluginId && forgePlugins.length) {
      setActivePluginId(forgePlugins[0].id);
    }
  }, [activePluginId, forgePlugins]);

  useEffect(() => {
    if (!activePlugin) {
      setConnection(null);
      return;
    }
    let cancelled = false;
    setConnectionStatus(null);
    setConnectionError(null);
    setApiKey("");
    setClearApiKey(false);
    setBaseUrl(activePlugin.api.defaultBaseUrl);
    setAuthType(activePlugin.api.authType);
    setAuthHeader(activePlugin.api.authHeader);
    setAuthQueryParameter(activePlugin.api.authQueryParameter);
    setVariablesText("{}");
    setHeadersText("{}");
    setLastTestData(undefined);
    setMappingWarnings([]);

    void window.nexus?.forge
      .getConnection(activePlugin.id)
      .then((value) => {
        if (cancelled) return;
        setConnection(value);
        setBaseUrl(value.baseUrl);
        setAuthType(value.authType);
        setAuthHeader(value.authHeader);
        setAuthQueryParameter(value.authQueryParameter);
        setVariablesText(JSON.stringify(value.variables, null, 2));
        setHeadersText(JSON.stringify(value.headers, null, 2));
      })
      .catch((error) => {
        if (!cancelled) {
          setConnectionError(
            error instanceof Error ? error.message : "无法读取 API 连接配置。"
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activePluginKey]);

  async function generate(event?: FormEvent) {
    event?.preventDefault();
    const content = prompt.trim();
    if (!content || generating) return;
    const nextMessages: ForgeMessage[] = [
      ...messages,
      { role: "user", content }
    ];
    setMessages(nextMessages);
    setPrompt("");
    setGenerating(true);
    setGenerationError(null);
    setValidationErrors([]);
    setQuestions([]);

    try {
      if (!window.nexus?.forge) throw new Error("Forge 服务不可用。");
      const result: ForgeGenerationResult = await window.nexus.forge.generate({
        messages: nextMessages.slice(-24),
        apiDocs: apiDocs.trim() || undefined,
        currentPlugin: draft ?? undefined
      });
      if (!result.ok) {
        setGenerationError(result.error ?? "生成失败。");
        setValidationErrors(result.validationErrors ?? []);
        return;
      }
      setMessages([
        ...nextMessages,
        { role: "assistant", content: result.reply }
      ]);
      setPlan(result.plan);
      setQuestions(result.questions);
      if (result.plugin) setDraft(result.plugin);
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : "生成失败。");
    } finally {
      setGenerating(false);
    }
  }

  async function installDraft() {
    if (!draft || !window.nexus?.forge) return;
    setInstalling(true);
    setGenerationError(null);
    try {
      const installed = await window.nexus.forge.install(draft);
      setDraft(installed);
      setActivePluginId(installed.id);
      await refreshForgePlugins();
      setPreviewRefresh((value) => value + 1);
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : "安装插件失败。");
    } finally {
      setInstalling(false);
    }
  }

  async function uninstall(plugin: ForgePlugin) {
    if (!window.nexus?.forge) return;
    if (!window.confirm(`卸载“${plugin.name}”？已放在布局中的组件会暂时隐藏。`)) return;
    try {
      await window.nexus.forge.uninstall(plugin.id);
      await refreshForgePlugins();
      if (activePluginId === plugin.id) setActivePluginId(null);
      if (draft?.id === plugin.id) setDraft(null);
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "卸载失败。");
    }
  }

  async function saveConnection() {
    if (!activePlugin || !window.nexus?.forge) return null;
    setConnectionBusy(true);
    setConnectionError(null);
    setConnectionStatus(null);
    try {
      const variables = parseStringMap(variablesText, "插件参数");
      const headers = parseStringMap(headersText, "固定 Headers");
      const saved = await window.nexus.forge.saveConnection(activePlugin.id, {
        baseUrl,
        authType,
        authHeader,
        authQueryParameter,
        apiKey: apiKey.trim() || undefined,
        clearApiKey,
        variables,
        headers
      });
      setConnection(saved);
      setApiKey("");
      setClearApiKey(false);
      setConnectionStatus("连接配置已安全保存。");
      return saved;
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "保存连接失败。");
      return null;
    } finally {
      setConnectionBusy(false);
    }
  }

  async function testConnection() {
    if (!activePlugin || !window.nexus?.forge) return;
    setConnectionBusy(true);
    setConnectionStatus(null);
    setConnectionError(null);
    try {
      const result = await window.nexus.forge.fetchWidget(
        activePlugin.id,
        activePlugin.widgets[0].id
      );
      if (result.ok) {
        const audit = auditForgeWidget(activePlugin.widgets[0], result.data);
        setLastTestData(result.data);
        setMappingWarnings(audit.warnings);
        setPreviewRefresh((value) => value + 1);
        setConnectionStatus(
          [
            `连接成功 · HTTP ${result.status ?? 200}`,
            audit.ok
              ? `原生映射检查通过 · ${audit.checked} 个字段`
              : `发现 ${audit.warnings.length} 个映射问题`,
            summarizeData(result.data)
          ].join("\n")
        );
      } else {
        setLastTestData(undefined);
        setMappingWarnings([]);
        setConnectionError(result.error ?? "API 测试失败。");
      }
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "API 测试失败。");
    } finally {
      setConnectionBusy(false);
    }
  }

  async function calibrateWithResponse() {
    if (
      !activePlugin ||
      !window.nexus?.forge ||
      lastTestData === undefined ||
      calibrating
    ) {
      return;
    }
    setCalibrating(true);
    setGenerationError(null);
    setValidationErrors([]);
    try {
      const serialized =
        JSON.stringify(lastTestData, null, 2) ?? String(lastTestData);
      const responseContext =
        serialized.length > 35_000
          ? `${serialized.slice(0, 35_000)}\n…响应已截断`
          : serialized;
      const nextMessages: ForgeMessage[] = [
        ...messages,
        {
          role: "user",
          content:
            "请根据这次真实 API 响应校准字段映射和原生展示层级。保留插件与组件 ID，返回完整的新版本，并优先保证收起态一眼可读。"
        }
      ];
      const result: ForgeGenerationResult = await window.nexus.forge.generate({
        messages: nextMessages.slice(-24),
        apiDocs: `用户明确点击“用真实响应校准”。真实 API 响应如下：\n${responseContext}`,
        currentPlugin: activePlugin
      });
      if (!result.ok) {
        setGenerationError(result.error ?? "响应校准失败。");
        setValidationErrors(result.validationErrors ?? []);
        return;
      }
      setMessages([
        ...nextMessages,
        { role: "assistant", content: result.reply }
      ]);
      setPlan(result.plan);
      setQuestions(result.questions);
      if (result.plugin) {
        setDraft(result.plugin);
        setConnectionStatus(
          "AI 已生成响应校准稿。检查原生预览后，点击“更新插件”应用。"
        );
      }
    } catch (error) {
      setGenerationError(error instanceof Error ? error.message : "响应校准失败。");
    } finally {
      setCalibrating(false);
    }
  }

  async function copyPluginJson() {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(draft, null, 2));
      setGenerationError(null);
    } catch {
      setGenerationError("无法写入剪贴板。");
    }
  }

  function resetConversation() {
    setMessages(INITIAL_MESSAGES);
    setPrompt("");
    setDraft(null);
    setPlan([]);
    setQuestions([]);
    setGenerationError(null);
    setValidationErrors([]);
    setLastTestData(undefined);
    setMappingWarnings([]);
  }

  return (
    <main className={`plugin-page forge-page ${embedded ? "is-embedded" : ""}`}>
      <header className="plugin-page-header">
        <div>
          <span className="plugin-eyebrow">
            <WandSparkles size={13} />
            NEXUS FORGE
          </span>
          <h1>插件</h1>
        </div>
        <div className="forge-header-badges">
          <span className={aiSettings?.apiKeyConfigured ? "is-ready" : ""}>
            <i />
            {aiSettings?.apiKeyConfigured ? "已配置" : "未配置"}
          </span>
          <span>{forgePlugins.length} 个插件</span>
          <span className="forge-sandbox-badge">
            <ShieldCheck size={12} />
            GET · 同源沙箱
          </span>
        </div>
      </header>

      <div className="forge-workspace">
        <section className="forge-copilot">
          <header className="forge-section-header">
            <div>
              <span><Sparkles size={13} />生成插件</span>
              <strong>{draft ? draft.name : "新建 API 插件"}</strong>
            </div>
            <button type="button" onClick={resetConversation}>
              <RefreshCw size={12} />
              新对话
            </button>
          </header>

          <div className="forge-message-list">
            {messages.map((message, index) => (
              <article
                className={`forge-message forge-message--${message.role}`}
                key={`${message.role}-${index}`}
              >
                <span>{message.role === "assistant" ? "FORGE" : "你"}</span>
                <p>{message.content}</p>
              </article>
            ))}
            {generating || calibrating ? (
              <article className="forge-message forge-message--assistant">
                <span>FORGE</span>
                <p className="forge-thinking">
                  <span />
                  {calibrating
                    ? "正在校准字段…"
                    : "正在生成插件…"}
                </p>
              </article>
            ) : null}

            {plan.length ? (
              <div className="forge-plan">
                <span>本次实现</span>
                {plan.map((item, index) => (
                  <div key={`${item}-${index}`}>
                    <CheckCircle2 size={12} />
                    <p>{item}</p>
                  </div>
                ))}
              </div>
            ) : null}

            {questions.length ? (
              <div className="forge-questions">
                <CircleAlert size={13} />
                <div>
                  <strong>需要补充</strong>
                  {questions.map((question, index) => (
                    <p key={`${question}-${index}`}>{question}</p>
                  ))}
                </div>
              </div>
            ) : null}

            {generationError ? (
              <div className="forge-error-card" role="alert">
                <CircleAlert size={14} />
                <div>
                  <strong>{generationError}</strong>
                  {validationErrors.map((error, index) => (
                    <code key={`${error}-${index}`}>{error}</code>
                  ))}
                </div>
              </div>
            ) : null}

            {draft ? (
              <article className="forge-draft">
                <header>
                  <span className="forge-draft-icon"><Code2 size={16} /></span>
                  <div>
                    <span>插件草稿</span>
                    <h2>{draft.name}</h2>
                    <p>{draft.description}</p>
                  </div>
                  <span className={installedDraft ? "is-installed" : ""}>
                    {installedDraft ? "已安装" : "草稿"}
                  </span>
                </header>
                <div className="forge-design-strip">
                  <span>展示方式</span>
                  <span>{draft.widgets[0].design.archetype}</span>
                  <span>{draft.widgets[0].design.accent}</span>
                  <span>{draft.widgets[0].design.compactEmphasis}</span>
                </div>
                <div className="forge-draft-widgets">
                  {draft.widgets.map((widget) => (
                    <div key={widget.id}>
                      <Plug size={12} />
                      <span>
                        <strong>{widget.name}</strong>
                        <small>{widget.request.path}</small>
                      </span>
                      {installedDraft ? (
                        <button
                          type="button"
                          title="放入展开态画布"
                          onClick={() => onPlaceWidget(widget.id)}
                        >
                          <Plus size={12} />
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
                <div className="forge-draft-actions">
                  <button
                    type="button"
                    className="plugin-secondary-button"
                    onClick={() => void copyPluginJson()}
                  >
                    <Braces size={13} />
                    复制 JSON
                  </button>
                  {installedDraft ? (
                    <button
                      type="button"
                      className="plugin-secondary-button"
                      onClick={() => onPlaceWidget(draft.widgets[0].id)}
                    >
                      <LayoutDashboard size={13} />
                      放入展开态
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="plugin-primary-button"
                    disabled={installing}
                    onClick={() => void installDraft()}
                  >
                    {installedDraft ? <RefreshCw size={13} /> : <ArrowRight size={13} />}
                    {installing ? "正在安装" : installedDraft ? "更新插件" : "安装到 NEXUS"}
                  </button>
                </div>
                <details className="forge-json-details">
                  <summary>查看声明式插件定义</summary>
                  <pre>{JSON.stringify(draft, null, 2)}</pre>
                </details>
              </article>
            ) : null}
            {activePlugin ? (
              <ForgeLivePreview
                plugin={activePlugin}
                refreshKey={previewRefresh}
              />
            ) : null}
            <div ref={messagesEndRef} />
          </div>

          <form className="forge-composer" onSubmit={(event) => void generate(event)}>
            <div className="forge-starters">
              {STARTER_PROMPTS.map((starter) => (
                <button
                  type="button"
                  key={starter}
                  onClick={() => setPrompt(starter)}
                >
                  {starter}
                </button>
              ))}
            </div>
            <details className="forge-docs-input">
              <summary>
                <span><Braces size={12} />cURL / OpenAPI / JSON 响应</span>
                <small>
                  {apiDocs.length
                    ? `${sourceInspection.kind.toUpperCase()} · ${apiDocs.length} 字`
                    : "建议填写"}
                </small>
              </summary>
              <textarea
                value={apiDocs}
                maxLength={40_000}
                placeholder={"直接粘贴 cURL、OpenAPI 片段或真实响应 JSON。\n例如：curl https://api.example.com/v1/weather?city=Shanghai\n{ \"current\": { \"temp\": 22 } }"}
                onChange={(event) => setApiDocs(event.target.value)}
              />
              {apiDocs.trim() ? (
                <div className="forge-source-inspection">
                  <span>{sourceInspection.kind.toUpperCase()}</span>
                  {sourceInspection.method ? (
                    <span>{sourceInspection.method}</span>
                  ) : null}
                  {sourceInspection.baseUrl ? (
                    <span>{sourceInspection.baseUrl}</span>
                  ) : null}
                  {sourceInspection.paths.length ? (
                    <span>
                      {sourceInspection.paths.length} 个接口
                    </span>
                  ) : null}
                  {sourceInspection.containsCredential ? (
                    <span className="is-protected">
                      <ShieldCheck size={10} />
                      凭据已识别，发送前自动脱敏
                    </span>
                  ) : null}
                  {sourceInspection.warning ? (
                    <p>{sourceInspection.warning}</p>
                  ) : null}
                </div>
              ) : null}
            </details>
            <textarea
              value={prompt}
              maxLength={20_000}
              placeholder={
                draft
                  ? "说明要修改的内容"
                  : "说明组件需要显示什么"
              }
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void generate();
                }
              }}
            />
            <div className="forge-composer-footer">
              <span>
                {aiSettings?.apiKeyConfigured
                  ? "Enter 生成 · Shift + Enter 换行"
                  : "请先在「设置 → API 管理」配置模型"}
              </span>
              <button
                type="submit"
                className="plugin-primary-button"
                disabled={generating || !prompt.trim()}
              >
                <Send size={13} />
                {draft ? "迭代插件" : "生成插件"}
              </button>
            </div>
          </form>
        </section>

        <aside className="forge-sidebar">
          <section className="forge-installed-panel">
            <header className="forge-side-heading">
              <div>
                <span>已安装</span>
                <strong>插件</strong>
              </div>
              <span>{forgePlugins.length}</span>
            </header>
            <div className="forge-plugin-list">
              {forgePlugins.length ? (
                forgePlugins.map((plugin) => (
                  <div
                    className={`forge-plugin-item ${
                      activePluginId === plugin.id ? "is-active" : ""
                    }`}
                    key={plugin.id}
                  >
                    <button
                      type="button"
                      onClick={() => setActivePluginId(plugin.id)}
                    >
                      <span><Plug size={13} /></span>
                      <div>
                        <strong>{plugin.name}</strong>
                        <small>{plugin.widgets.length} 个组件 · v{plugin.version}</small>
                      </div>
                    </button>
                    <button
                      type="button"
                      title="用 AI 继续迭代"
                      onClick={() => {
                        setDraft(plugin);
                        setPlan([]);
                        setQuestions([]);
                        setMessages((current) => [
                          ...current,
                          {
                            role: "assistant",
                            content: `已将“${plugin.name}”设为当前迭代对象。直接告诉我要改哪里。`
                          }
                        ]);
                      }}
                    >
                      <Sparkles size={12} />
                    </button>
                  </div>
                ))
              ) : (
                <div className="plugin-empty-state">
                  暂无插件
                </div>
              )}
            </div>
          </section>

          {activePlugin ? (
            <section className="forge-connection-panel">
              <header className="forge-side-heading">
                <div>
                  <span>CONNECTION</span>
                  <strong>API 连接</strong>
                </div>
                <span className={connection?.apiKeyConfigured ? "is-ready" : ""}>
                  <i />
                  {connection?.apiKeyConfigured ? "KEY SET" : "NO KEY"}
                </span>
              </header>

              <div className="forge-connection-body">
                <label>
                  <span>Base URL</span>
                  <input
                    type="url"
                    value={baseUrl}
                    required
                    onChange={(event) => setBaseUrl(event.target.value)}
                  />
                </label>
                <label>
                  <span>认证方式</span>
                  <select
                    value={authType}
                    onChange={(event) =>
                      setAuthType(event.target.value as ForgeConnection["authType"])
                    }
                  >
                    <option value="bearer">Bearer Token</option>
                    <option value="header">自定义 Header</option>
                    <option value="query">Query Parameter</option>
                    <option value="none">无需认证</option>
                  </select>
                </label>
                {authType === "header" ? (
                  <label>
                    <span>Header 名称</span>
                    <input
                      value={authHeader}
                      onChange={(event) => setAuthHeader(event.target.value)}
                    />
                  </label>
                ) : null}
                {authType === "query" ? (
                  <label>
                    <span>Query 参数名</span>
                    <input
                      value={authQueryParameter}
                      onChange={(event) => setAuthQueryParameter(event.target.value)}
                    />
                  </label>
                ) : null}
                {authType !== "none" ? (
                  <label>
                    <span>API Key</span>
                    <input
                      type="password"
                      value={apiKey}
                      placeholder={
                        connection?.apiKeyConfigured ? "已安全保存，留空保持不变" : "输入密钥"
                      }
                      onChange={(event) => setApiKey(event.target.value)}
                    />
                  </label>
                ) : null}
                {connection?.apiKeyConfigured && authType !== "none" ? (
                  <label className="forge-checkbox-row">
                    <input
                      type="checkbox"
                      checked={clearApiKey}
                      onChange={(event) => setClearApiKey(event.target.checked)}
                    />
                    删除已保存的密钥
                  </label>
                ) : null}
                <label>
                  <span>插件参数 · JSON</span>
                  <textarea
                    value={variablesText}
                    spellCheck={false}
                    onChange={(event) => setVariablesText(event.target.value)}
                  />
                </label>
                <label>
                  <span>固定 Headers · JSON</span>
                  <textarea
                    value={headersText}
                    spellCheck={false}
                    onChange={(event) => setHeadersText(event.target.value)}
                  />
                </label>
                <div className="forge-security-note">
                  <ShieldCheck size={13} />
                  <span>密钥由 Windows 安全存储加密；固定 Headers 不应放密钥。</span>
                </div>

                {connectionStatus ? (
                  <pre className="forge-test-result">{connectionStatus}</pre>
                ) : null}
                {connectionError ? (
                  <p className="form-error">{connectionError}</p>
                ) : null}
                {mappingWarnings.length ? (
                  <div className="forge-mapping-warnings">
                    <CircleAlert size={13} />
                    <div>
                      <strong>字段映射需要校准</strong>
                      {mappingWarnings.slice(0, 5).map((warning) => (
                        <p key={warning}>{warning}</p>
                      ))}
                    </div>
                  </div>
                ) : null}
                {lastTestData !== undefined ? (
                  <button
                    type="button"
                    className="forge-calibrate-button"
                    disabled={calibrating || generating}
                    onClick={() => void calibrateWithResponse()}
                  >
                    <Sparkles size={13} />
                    {calibrating ? "正在校准" : "用真实响应校准"}
                    <small>只在你点击后，将响应发送给生成模型</small>
                  </button>
                ) : null}

                <div className="forge-connection-actions">
                  <button
                    type="button"
                    className="plugin-secondary-button"
                    disabled={connectionBusy}
                    onClick={() => void saveConnection()}
                  >
                    <Save size={13} />
                    保存
                  </button>
                  <button
                    type="button"
                    className="plugin-primary-button"
                    disabled={connectionBusy}
                    onClick={() => void testConnection()}
                  >
                    <KeyRound size={13} />
                    测试第一个组件
                  </button>
                </div>
                <div className="forge-plugin-admin">
                  <button
                    type="button"
                    onClick={() => void window.nexus?.forge.reveal(activePlugin.id)}
                  >
                    <FolderOpen size={12} />
                    打开插件目录
                  </button>
                  <button type="button" onClick={() => void uninstall(activePlugin)}>
                    <Trash2 size={12} />
                    卸载
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <section className="forge-connection-empty">
              <Plug size={18} />
              <strong>选择插件后配置连接</strong>
              <p></p>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
