import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check, LoaderCircle, Pause, Play, RefreshCw, Trash2 } from "lucide-react";
import type { ApiManagerSnapshot, CredentialMode } from "../../../shared/api-management";
import { environmentKeyName } from "../../../shared/api-management";
import type { VoiceSettingsInput } from "../../../shared/voice";
import { useNexusData } from "../../lib/NexusDataContext";
import "./api-manager.css";
type Role = "chat" | "voice" | "embedding";
const names: Record<Role, string> = { chat: "对话", voice: "语音识别", embedding: "向量检索" };
const sourceNames: Record<CredentialMode, string> = { stored: "手动保存", environment: "环境变量", none: "不使用密钥", shared: "共用对话密钥" };
const presets: Record<VoiceSettingsInput["provider"], {
  baseUrl: string;
  model: string;
}> = {
  deepseek: { baseUrl: "https://api.deepseek.com", model: "" },
  openai: { baseUrl: "https://api.openai.com/v1", model: "whisper-1" },
  whisper: { baseUrl: "http://127.0.0.1:8080", model: "" },
  aliyun: { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen3-asr-flash" },
  openless: { baseUrl: "http://127.0.0.1", model: "" },
};
interface Editor {
  baseUrl: string;
  model: string;
  credentialMode: CredentialMode;
  enabled: boolean;
  provider: VoiceSettingsInput["provider"];
  protocol: "chat" | "responses";
  learnMemory: boolean;
}
function editorFor(snapshot: ApiManagerSnapshot, role: Role): Editor {
  const value = snapshot[role];
  return { baseUrl: value.baseUrl, model: value.model, credentialMode: value.credentialMode ?? "stored", enabled: value.enabled !== false,
    provider: snapshot.voice.provider, protocol: snapshot.chat.protocol ?? "chat", learnMemory: snapshot.chat.learnMemory ?? true };
}
function sourceLabel(value: ApiManagerSnapshot[Role]): string {
  const mode = value.credentialMode ?? "stored";
  return sourceNames[mode] + (mode === "shared" && "sharedSource" in value && value.sharedSource ? ` · ${sourceNames[value.sharedSource]}` : "");
}
function message(cause: unknown): string { return cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "操作失败，请重试。"; }
export function ApiManagerView({ embedded = false, onBack }: {
  embedded?: boolean;
  onBack?(): void;
}) {
  const { saveAiSettings } = useNexusData();
  const [snapshot, setSnapshot] = useState<ApiManagerSnapshot | null>(null);
  const [role, setRole] = useState<Role>("chat");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saved, setSaved] = useState("");
  const [key, setKey] = useState(""), [clearKey, setClearKey] = useState(false);
  const [status, setStatus] = useState(""), [error, setError] = useState("");
  const [saving, setSaving] = useState(false), [testing, setTesting] = useState<Role | null>(null), [controlBusy, setControlBusy] = useState(false);
  const initialized = useRef(false), mounted = useRef(true);
  const session = useRef({ role: "chat" as Role, dirty: false });
  const refresh = useCallback(async () => {
    if (!window.nexus)
      throw new Error("请在 NEXUS 桌面端管理 API。");
    const next = await window.nexus.apiManager.snapshot();
    if (!mounted.current)
      return;
    setSnapshot(next);
    if (!initialized.current || !session.current.dirty) {
      const value = editorFor(next, session.current.role);
      setEditor(value);
      setSaved(JSON.stringify(value));
      initialized.current = true;
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void refresh().catch(cause => setError(message(cause)));
    const timer = window.setInterval(() => void refresh().catch(() => undefined), 4000);
    return () => { mounted.current = false; window.clearInterval(timer); };
  }, [refresh]);
  const dirty = !!editor && (JSON.stringify(editor) !== saved || !!key || clearKey);
  session.current = { role, dirty };
  const current = snapshot?.[role];
  const externalVoice = role === "voice" && editor?.provider === "openless";
  const localEmbedding = role === "embedding" && (!editor?.baseUrl || !editor?.model);
  let variable: string | undefined;
  try {
    variable = editor?.baseUrl ? environmentKeyName(editor.baseUrl) : undefined;
  }
  catch { /* URL is editable. */ }
  function edit(patch: Partial<Editor>) { setEditor(previous => previous ? { ...previous, ...patch } : previous); setStatus(""); }
  function choose(next: Role) {
    if (!snapshot || next === role || saving || testing || dirty)
      return;
    const value = editorFor(snapshot, next);
    session.current = { role: next, dirty: false };
    setRole(next);
    setEditor(value);
    setSaved(JSON.stringify(value));
    setKey("");
    setClearKey(false);
    setStatus("");
    setError("");
  }
  function reset() {
    if (!snapshot)
      return;
    const value = editorFor(snapshot, role);
    setEditor(value);
    setSaved(JSON.stringify(value));
    setKey("");
    setClearKey(false);
    setStatus("");
    setError("");
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editor)
      return;
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const common = { baseUrl: editor.baseUrl.trim(), model: editor.model.trim(), credentialMode: editor.credentialMode, enabled: editor.enabled, apiKey: key || undefined, clearApiKey: clearKey };
      if (role === "chat")
        await saveAiSettings({ ...common, credentialMode: editor.credentialMode as Exclude<CredentialMode, "shared">, protocol: editor.protocol, learnMemory: editor.learnMemory });
      else if (role === "voice")
        await window.nexus!.voice.saveSettings({ ...common, provider: editor.provider, useAiKey: editor.credentialMode === "shared" });
      else
        await window.nexus!.knowledge.saveEmbeddingSettings({ ...common, useAiKey: editor.credentialMode === "shared" });
      const next = await window.nexus!.apiManager.snapshot();
      if (!mounted.current)
        return;
      const value = editorFor(next, role);
      setSnapshot(next);
      setEditor(value);
      setSaved(JSON.stringify(value));
      setKey("");
      setClearKey(false);
      setStatus("已保存");
    }
    catch (cause) {
      if (mounted.current)
        setError(message(cause));
    }
    finally {
      if (mounted.current)
        setSaving(false);
    }
  }
  async function test() {
    setTesting(role);
    setError("");
    setStatus("");
    try {
      const result = await window.nexus!.apiManager.test(role);
      if (!mounted.current)
        return;
      if (result.ok)
        setStatus(`${result.message} · ${(result.durationMs / 1000).toFixed(1)} 秒`);
      else
        setError(result.message);
      await refresh();
    }
    catch (cause) {
      if (mounted.current)
        setError(message(cause));
    }
    finally {
      if (mounted.current)
        setTesting(null);
    }
  }
  async function control(action: () => Promise<unknown>) {
    setControlBusy(true);
    setError("");
    try {
      await action();
      await refresh();
    }
    catch (cause) {
      if (mounted.current)
        setError(message(cause));
    }
    finally {
      if (mounted.current)
        setControlBusy(false);
    }
  }
  return (<main className={`api-manager ${embedded ? "api-manager--embedded" : "plugin-page"}`}>
   <header className="plugin-page-header api-manager-header">
    <div className="api-title-row">
     {onBack ? <button className="icon-button" aria-label="返回" onClick={onBack}><ArrowLeft size={18}/></button> : null}
     {!embedded && <h1>API 管理</h1>}
    </div>
    <button className="plugin-secondary-button" disabled={controlBusy} onClick={() => void control(refresh)}><RefreshCw size={13}/>刷新</button>
   </header>
   <div className="api-scroll">
    {snapshot ? <>
     <section className={`api-policy ${!snapshot.policy.requestsEnabled ? "is-paused" : ""}`} aria-label="API 调用控制">
      <div><strong>{snapshot.policy.requestsEnabled ? "允许 API 调用" : "API 调用已暂停"}</strong><span>对话、语音、向量及插件 HTTP 请求{snapshot.activeRequests ? ` · ${snapshot.activeRequests} 个进行中` : ""}</span></div>
      <button className="plugin-secondary-button" disabled={controlBusy} onClick={() => void control(() => window.nexus!.apiManager.savePolicy({ requestsEnabled: !snapshot.policy.requestsEnabled }))}>
       {snapshot.policy.requestsEnabled ? <Pause size={14}/> : <Play size={14}/>}{snapshot.policy.requestsEnabled ? "暂停调用" : "恢复调用"}
      </button>
     </section>
     {!snapshot.policy.requestsEnabled ? <p className="api-hint">已停止新请求并取消正在等待的响应。已经发出的请求仍可能计费。</p> : null}
     <div className="api-workspace">
      <nav className="api-service-list" aria-label="API 服务">
       {(["chat", "voice", "embedding"] as const).map(item => {
        const service = snapshot[item];
        return <button key={item} type="button" className={role === item ? "is-selected" : ""} aria-current={role === item ? "page" : undefined} disabled={saving || !!testing || (dirty && item !== role)} onClick={() => choose(item)}>
         <strong>{names[item]}<span className={`api-dot ${service.enabled !== false ? "is-on" : ""}`}/></strong>
         <span>{item === "embedding" && (!service.baseUrl || !service.model) ? "本地检索" : item === "voice" && snapshot.voice.provider === "openless" ? "外部输入" : sourceLabel(service)}</span>
         <small>{service.enabled === false ? "已停用" : service.apiKeyConfigured ? "密钥可用" : service.credentialMode === "none" ? "无需密钥" : "未配置密钥"}</small>
        </button>;
      })}
       {dirty ? <small className="api-hint">保存或撤销修改后可切换服务。</small> : null}
      </nav>
      {editor && current ? <form className="api-editor" aria-label={`${names[role]} API 配置`} onSubmit={save}>
       <div className="api-section-title"><h3>{names[role]}</h3><label className="api-checkbox"><input type="checkbox" checked={editor.enabled} onChange={event => edit({ enabled: event.target.checked })}/>启用服务</label></div>
       <fieldset disabled={saving || !!testing}>
        {role === "voice" ? <label>识别方式<select value={editor.provider} onChange={event => { const provider = event.target.value as Editor["provider"]; edit({ provider, ...presets[provider], credentialMode: "stored" }); setKey(""); setClearKey(false); }}>
         <option value="deepseek">DeepSeek</option><option value="openai">兼容 OpenAI</option><option value="whisper">本地 whisper.cpp</option><option value="aliyun">阿里云</option><option value="openless">OpenLess 外部输入</option>
        </select></label> : null}
        {externalVoice ? <p className="api-hint">使用 OpenLess 自己的快捷键，将文字写入对话输入框。它的服务和密钥由 OpenLess 管理。</p> : <>
         <label>服务地址<input type="url" value={editor.baseUrl} required={role !== "embedding"} placeholder={role === "embedding" ? "留空使用本地检索" : "https://…"} onChange={event => edit({ baseUrl: event.target.value })} spellCheck={false}/></label>
         <div className="api-field-row">
          <label>模型<input value={editor.model} required={role === "chat"} maxLength={120} placeholder={role === "embedding" ? "留空使用本地检索" : role === "voice" ? "使用服务默认值" : "模型名称"} onChange={event => edit({ model: event.target.value })} spellCheck={false}/></label>
          {role === "chat" ? <label>接口协议<select value={editor.protocol} onChange={event => edit({ protocol: event.target.value as Editor["protocol"] })}><option value="chat">Chat Completions</option><option value="responses">Responses</option></select></label> : null}
         </div>
         <label>密钥来源<select value={editor.credentialMode} onChange={event => { edit({ credentialMode: event.target.value as CredentialMode }); setKey(""); }}>
          <option value="stored">手动保存</option><option value="environment">环境变量（手动启用）</option><option value="none">不使用密钥</option>{role !== "chat" ? <option value="shared">共用对话密钥</option> : null}
         </select></label>
         {editor.credentialMode === "stored" ? <label>API Key<input type="password" autoComplete="new-password" value={key} maxLength={4096} placeholder={clearKey ? "保存后删除原密钥" : current.hasStoredKey ? "已保存 · 输入新密钥可替换" : "填写密钥"} onChange={event => { setKey(event.target.value); if (event.target.value)
          setClearKey(false); setStatus(""); }} spellCheck={false}/></label> : null}
         {editor.credentialMode === "environment" ? <p className="api-hint">{variable ? `启用后仅从应用进程读取 ${variable}，不会复制保存其内容。` : "此地址不支持环境变量，请选择手动保存。"}</p> : null}
         {editor.credentialMode === "shared" ? <p className="api-hint">使用对话服务当前选择的密钥来源。两个服务地址必须属于同一站点。</p> : null}
         {editor.credentialMode === "none" ? <p className="api-hint">不发送认证密钥，适用于无需认证的服务。</p> : null}
         {current.hasStoredKey ? <label className="api-checkbox"><input type="checkbox" checked={clearKey} onChange={event => { setClearKey(event.target.checked); if (event.target.checked)
          setKey(""); }}/>删除已保存的密钥</label> : null}
         <div className="api-source-state"><span>当前生效</span><strong>{sourceLabel(current)}</strong><span>{current.apiKeyConfigured ? "密钥可用" : "无可用密钥"}</span></div>
         {current.credentialError ? <p className="api-hint">{current.credentialError}</p> : null}
         {role === "embedding" ? <p className="api-hint">启用云端向量检索会发送待索引的笔记正文与检索词。留空或停用时使用本地检索。</p> : null}
        </>}
        {role === "chat" ? <label className="api-checkbox"><input type="checkbox" checked={editor.learnMemory} onChange={event => edit({ learnMemory: event.target.checked })}/>允许从对话补充个人记忆</label> : null}
       </fieldset>
       <div className="api-editor-actions">
        <button className="plugin-primary-button" type="submit" disabled={saving || !!testing || !dirty}>{saving ? <LoaderCircle className="api-spin" size={14}/> : <Check size={14}/>}保存</button>
        {dirty ? <button className="plugin-secondary-button" type="button" disabled={saving} onClick={reset}>撤销修改</button> : null}
        <button className="plugin-secondary-button api-test-button" type="button" disabled={dirty || saving || !!testing || !snapshot.policy.requestsEnabled || !editor.enabled || externalVoice || localEmbedding} onClick={() => void test()}>{testing === role ? <LoaderCircle className="api-spin" size={14}/> : null}发送测试请求</button>
       </div>
       {!externalVoice && !localEmbedding ? <p className="api-hint">测试可能计费。{role === "chat" ? "只发送固定短句。" : role === "voice" ? "只发送生成的 1 秒静音，不使用麦克风。" : "只发送固定短句，不读取笔记。"}</p> : null}
       {status ? <p className="api-feedback" role="status">{status}</p> : null}
      </form> : null}
     </div>
     <section className="api-plugin-section" aria-label="插件 API">
      <div className="api-section-title"><h3>插件 API</h3><span>{snapshot.plugins.length} 个</span></div>
      {snapshot.plugins.length ? snapshot.plugins.map(plugin => <div className="api-plugin-row" key={plugin.id}>
       <div><strong>{plugin.name}</strong><span title={plugin.baseUrl}>{plugin.baseUrl}</span><small>{plugin.authType === "none" ? "无需认证" : plugin.apiKeyConfigured ? "独立保存的密钥" : "未配置密钥"}</small></div>
       <button className="plugin-secondary-button" disabled={controlBusy} onClick={() => void control(() => window.nexus!.apiManager.updatePlugin({ pluginId: plugin.id, enabled: !plugin.enabled }))}>{plugin.enabled ? "停用" : "启用"}</button>
       {plugin.apiKeyConfigured ? <button className="plugin-secondary-button" disabled={controlBusy} onClick={() => void control(() => window.nexus!.apiManager.updatePlugin({ pluginId: plugin.id, clearApiKey: true }))}>删除密钥</button> : null}
      </div>) : <p className="api-hint">暂无插件接口。可在「设置 → 插件」中添加和配置。</p>}
     </section>
     <section className="api-history" aria-label="最近请求">
      <div className="api-section-title"><h3>最近请求</h3><button className="plugin-secondary-button" disabled={controlBusy || !snapshot.requests.length} onClick={() => void control(() => window.nexus!.apiManager.clearHistory())}><Trash2 size={13}/>清空记录</button></div>
      <p className="api-hint">保留最近 80 条，仅记录站点、状态和耗时，不记录密钥或正文。</p>
      {snapshot.requests.length ? <div className="api-table-scroll"><table><thead><tr><th>时间</th><th>服务 / 来源</th><th>站点</th><th>结果</th><th>耗时</th></tr></thead><tbody>{snapshot.requests.map(request => <tr key={request.id}>
       <td>{new Date(request.at).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })}</td>
       <td>{request.service === "news" ? "行业新闻" : request.service === "plugin" ? "插件" : names[request.service]}{request.trigger === "test" ? " · 测试" : ""}<small>{sourceNames[request.credentialSource]}</small></td>
       <td title={request.origin}>{request.origin}</td><td>{request.outcome === "success" ? "成功" : request.outcome === "cancelled" ? "已取消" : "失败"}{request.status ? ` · ${request.status}` : ""}</td><td>{(request.durationMs / 1000).toFixed(1)}s</td>
      </tr>)}</tbody></table></div> : <p className="api-empty">还没有请求记录</p>}
     </section>
    </> : <p className="api-hint">正在读取配置…</p>}
    {error ? <p className="api-error" role="alert">{error}</p> : null}
   </div>
  </main>);
}
