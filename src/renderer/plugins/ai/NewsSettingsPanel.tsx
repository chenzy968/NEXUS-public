import { useEffect, useState, type FormEvent } from "react";
import type { NewsSettingsView } from "../../../shared/news";
import { newsError } from "./news-error";
import "./news.css";

export function NewsSettingsPanel() {
  const [draft, setDraft] = useState<NewsSettingsView | null>(null);
  const [key, setKey] = useState("");
  const [clear, setClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    let active = true;
    void window.nexus?.news.load().then(({ settings }) => {
      if (active) setDraft(settings);
    }).catch(cause => { if (active) setError(newsError(cause)); });
    return () => { active = false; };
  }, []);

  function edit(changes: Partial<NewsSettingsView>) {
    setDraft(current => current ? { ...current, ...changes } : current);
    setStatus("");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!window.nexus || !draft?.industry.trim() || busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const saved = await window.nexus.news.saveSettings({
        industry: draft.industry.trim(),
        days: draft.days,
        provider: draft.provider,
        ...(key.trim() && { apiKey: key.trim() }),
        clearApiKey: clear,
      });
      setDraft(saved);
      setKey("");
      setClear(false);
      setStatus("已保存");
    } catch (cause) {
      setError(newsError(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!draft) return <p role={error ? "alert" : "status"}>{error || "正在读取设置…"}</p>;

  return <form className="news-settings-form" onSubmit={event => void save(event)}>
    <fieldset disabled={busy}>
      <label>默认行业
        <input required value={draft.industry} maxLength={100} placeholder="如医药、新能源、计算机" onChange={event => edit({ industry: event.target.value })} />
      </label>
      <label>默认时间范围
        <select value={draft.days} onChange={event => edit({ days: Number(event.target.value) as NewsSettingsView["days"] })}>
          <option value={1}>近一天</option>
          <option value={3}>近三天</option>
          <option value={7}>近一周</option>
        </select>
      </label>
      <label>新闻来源
        <select value={draft.provider} onChange={event => {
          edit({ provider: event.target.value as NewsSettingsView["provider"] });
          setKey("");
        }}>
          <option value="feeds">公开订阅 · 无需密钥</option>
          <option value="tavily">Tavily · 全网检索</option>
        </select>
      </label>
      {draft.provider === "tavily" && <>
        <p>使用独立的 Tavily 密钥，按账户额度计费。</p>
        <label>Tavily API Key
          <input type="password" autoComplete="off" value={key} maxLength={1000}
            placeholder={draft.apiKeyConfigured ? "已保存，留空保留" : "填写 Tavily 密钥"} onChange={event => {
              setKey(event.target.value);
              setClear(false);
              setStatus("");
            }} />
        </label>
      </>}
      {draft.apiKeyConfigured && <label className="news-checkbox">
        <input type="checkbox" checked={clear} onChange={event => {
          setClear(event.target.checked);
          if (event.target.checked) setKey("");
          setStatus("");
        }} />删除已保存的检索密钥
      </label>}
    </fieldset>
    {error && <p className="form-error" role="alert">{error}</p>}
    <p className="news-settings-hint">在 AI 对话中说「帮我找最近的行业新闻」即可检索。</p>
    <div className="news-settings-actions">
      <button className="plugin-primary-button" type="submit" disabled={busy || !draft.industry.trim()}>{busy ? "保存中…" : "保存"}</button>
      <span role="status">{status}</span>
    </div>
  </form>;
}
