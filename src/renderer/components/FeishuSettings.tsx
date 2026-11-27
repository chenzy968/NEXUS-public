import { useEffect, useState } from "react";
import type { FeishuSnapshot } from "../../shared/feishu";
import "./feishu-settings.css";

export function FeishuSettings() {
  const [state, setState] = useState<FeishuSnapshot | null>(null);
  const [appId, setAppId] = useState("");
  const [secret, setSecret] = useState("");
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const service = window.nexus?.feishu;

  function load(value: FeishuSnapshot) {
    setState(value);
    setAppId(value.appId);
    setGroupIds(value.selectedIds);
    setEnabled(value.enabled);
  }

  useEffect(() => {
    if (!service) return;
    let active = true;
    void service.snapshot().then(value => { if (active) load(value); }).catch(cause => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [service]);

  useEffect(() => {
    if (!service || !state?.connected) return;
    let active = true;
    const timer = window.setInterval(() => void service.snapshot().then(value => { if (active) setState(value); }).catch(() => undefined), 2500);
    return () => { active = false; window.clearInterval(timer); };
  }, [service, state?.connected]);

  async function run(action: () => Promise<FeishuSnapshot>, apply: (value: FeishuSnapshot) => void = setState) {
    setBusy(true);
    setError("");
    try { apply(await action()); }
    catch (cause) { setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': Error: /, "") : "飞书连接失败。"); }
    finally { setBusy(false); }
  }

  if (!service) return <p>请在 NEXUS 桌面版设置飞书连接。</p>;

  return <div className="feishu-settings">
    <details open={!state?.connected}>
      <summary>配置飞书应用机器人</summary>
      <ol>
        <li>在飞书开放平台创建企业自建应用，开启机器人能力。</li>
        <li>申请查看群信息、读取会话消息和读取群内全部消息的权限（<code>im:chat:read</code>、<code>im:message:readonly</code>、<code>im:message.group_msg</code>）。</li>
        <li>发布应用，把机器人加入要同步的工作群，再填写应用凭证。</li>
      </ol>
      <button type="button" className="plugin-secondary-button" onClick={() => void service.openGuide()}>打开飞书官方说明</button>
    </details>
    <form onSubmit={event => {
      event.preventDefault();
      void run(() => service.connect({ appId, secret: secret || undefined }), value => { setSecret(""); load(value); });
    }}>
      <label>App ID<input value={appId} onChange={event => setAppId(event.target.value)} placeholder="cli_…" maxLength={104} spellCheck={false} required pattern="cli_[A-Za-z0-9]+" /></label>
      <label>App Secret<input type="password" autoComplete="off" maxLength={1024} required={!state?.connected || state.appId !== appId.trim()}
        value={secret} onChange={event => setSecret(event.target.value)} placeholder={state?.connected && state.appId === appId.trim() ? "已加密保存" : "从飞书后台复制"} /></label>
      <button className="plugin-secondary-button" type="submit" disabled={busy}>{state?.connected ? "刷新工作群" : "连接机器人"}</button>
    </form>
    {state?.connected && <>
      <fieldset disabled={busy}>
        <legend>同步范围</legend>
        <div className="feishu-group-list">
          {state.groups.length ? state.groups.map(group => <label className="feishu-check" key={group.id}>
            <input type="checkbox" checked={groupIds.includes(group.id)} disabled={groupIds.length >= 20 && !groupIds.includes(group.id)} onChange={event => {
              const checked = event.target.checked;
              setGroupIds(previous => checked ? [...previous, group.id] : previous.filter(id => id !== group.id));
            }} />{group.name}
          </label>) : <p>把机器人加入工作群后，刷新群列表。</p>}
        </div>
        <label className="feishu-check"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />自动加入日程</label>
      </fieldset>
      <p className="feishu-hint">从选群后开始同步。明确日期和时间的工作安排会自动加入日程，时长未说明时预留 30 分钟。</p>
      <div className="feishu-actions">
        <button type="button" className="plugin-primary-button" disabled={busy || (enabled && !groupIds.length)} onClick={() => void run(() => service.saveSync({ enabled, groupIds }), load)}>保存同步设置</button>
        <button type="button" className="plugin-secondary-button" disabled={busy || state.syncing || !state.selectedIds.length} onClick={() => void run(() => service.sync())}>立即同步</button>
      </div>
      <p className="feishu-hint" role="status">{state.syncing ? "正在同步…" : `${state.enabled ? "自动同步已开启" : "自动同步已暂停"}${state.lastSyncAt ? ` · ${new Date(state.lastSyncAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} · 新增 ${state.lastAdded} 项` : ""}`}</p>
    </>}
    {(error || state?.error) && <p className="form-error" role="alert">{error || state?.error}</p>}
  </div>;
}
