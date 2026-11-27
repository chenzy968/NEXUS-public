import { useEffect, useRef, useState } from "react";
import { FileText, FolderOpen, X } from "lucide-react";
import type { ImportBatch, ImportPreview, ImportProgress } from "../../../shared/knowledge-import";
import type { AiSettings } from "../../../shared/domain";
import { isLocalApi } from "../../../shared/api-management";
import "./knowledge-import.css";

const cleanError = (error: unknown) => String(error instanceof Error ? error.message : error).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
export const CATEGORY_NAMES = {identity:"身份与背景",preference:"偏好",habit:"做事习惯",goal:"目标",value:"重视的事",experience:"经历与情境"};
export function KnowledgeImportDialog({ hasVault, onClose, onSaved }: { hasVault: boolean; onClose(): void; onSaved(): void }) {
  const ref = useRef<HTMLDialogElement>(null), alive = useRef(true), token = useRef("");
  const [batch, setBatch] = useState<ImportBatch | null>(null), [selected, setSelected] = useState<string[]>([]), [preview, setPreview] = useState<ImportPreview | null>(null);
  const [edits, setEdits] = useState<Record<string,{title:string;understanding:string}>>({}), [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(""), [error,setError] = useState(""), [progress,setProgress] = useState<ImportProgress | null>(null), [settings,setSettings] = useState<AiSettings | null>(null);
  useEffect(() => { alive.current = true; ref.current!.showModal(); void window.nexus!.ai.getSettings().then(setSettings).catch(error => setError(cleanError(error))); return () => {alive.current = false;ref.current?.close();if(token.current)void window.nexus!.knowledge.cancelImport(token.current).catch(()=>undefined);}; },[]);
  useEffect(() => {
    if (busy !== "analyze" || !batch) return;
    const timer = setInterval(() => void window.nexus!.knowledge.importProgress(batch.token).then(value => {if(alive.current)setProgress(value);}).catch(()=>undefined),700);
    return () => clearInterval(timer);
  },[busy,batch?.token]);
  async function pick(kind: "files" | "vault" | "current") {
    setBusy("pick");setError("");
    try { const value = await window.nexus!.knowledge.pickSources(kind);if(value && alive.current){token.current=value.token;setBatch(value);setPreview(null);setSelected(value.documents.length <= 6 ? value.documents.map(doc=>doc.id) : []);setProgress(null);} }
    catch(error){if(alive.current)setError(cleanError(error));} finally{if(alive.current)setBusy("");}
  }
  async function analyze() {
    setBusy("analyze");setError("");setProgress({stage:"开始整理",completed:0,total:1,running:true});
    try { const value = await window.nexus!.knowledge.analyzeImport({token:batch!.token,ids:selected});if(alive.current){setPreview(value);setChosen(value.entries.map(entry=>entry.id));setEdits(Object.fromEntries(value.entries.map(entry=>[entry.id,{title:entry.title,understanding:entry.understanding}])));} }
    catch(error){if(alive.current)setError(cleanError(error));} finally{if(alive.current)setBusy("");}
  }
  async function save() {
    setBusy("save");setError("");
    try { await window.nexus!.knowledge.publishImport({token:preview!.token,entries:chosen.map(id=>({id,...edits[id]}))});onSaved();onClose(); }
    catch(error){if(alive.current)setError(cleanError(error));} finally{if(alive.current)setBusy("");}
  }
  const docs = batch?.documents.filter(doc=>selected.includes(doc.id)) ?? [], calls = docs.reduce((sum,doc)=>sum+doc.chunks,0)+1;
  const available = settings && settings.enabled !== false && (settings.apiKeyConfigured || settings.credentialMode === "none" || isLocalApi(settings.baseUrl));
  return <dialog ref={ref} className="knowledge-import-dialog" aria-labelledby="knowledge-import-title" onCancel={event=>{event.preventDefault();if(busy!=="save")onClose();}}>
    <header><div><h2 id="knowledge-import-title">从文章了解我</h2><p>{preview ? "审核模型的理解，保留你认可的部分。" : "读取你的周报、博客或随笔，归纳有依据的个人理解。"}</p></div><button className="icon-button" aria-label="关闭文章导入" disabled={busy==="save"} onClick={onClose}><X size={18}/></button></header>
    {!preview ? <>
      <div className="knowledge-import-pickers"><button className="plugin-secondary-button" disabled={!!busy} onClick={()=>void pick("files")}><FileText size={15}/>选择 Markdown</button><button className="plugin-secondary-button" disabled={!!busy} onClick={()=>void pick("vault")}><FolderOpen size={15}/>选择 Obsidian 仓库</button>{hasVault ? <button className="ai-text-button" disabled={!!busy} onClick={()=>void pick("current")}>使用已连接仓库</button> : null}</div>
      <p className="knowledge-import-hint">选择你本人写的文章。原文件只读，理解和出处单独保存在 NEXUS。</p>
      {batch ? <section className="knowledge-import-files" aria-label="待整理文章"><div className="knowledge-import-file-heading"><strong>{batch.documents.length} 篇文章</strong><button className="ai-text-button" disabled={!!busy} onClick={()=>setSelected(selected.length ? [] : batch.documents.slice(0,30).map(doc=>doc.id))}>{selected.length ? "取消选择" : "选择前 30 篇"}</button></div>{batch.documents.map(doc=><label key={doc.id}><input type="checkbox" disabled={!!busy || (!selected.includes(doc.id) && selected.length>=30)} checked={selected.includes(doc.id)} onChange={event=>setSelected(previous=>event.target.checked?[...previous,doc.id]:previous.filter(id=>id!==doc.id))}/><span><strong>{doc.title}</strong><small>{doc.path}</small></span><small>{doc.characters.toLocaleString()} 字</small></label>)}</section> : null}
      {batch?.warnings.map((warning,index)=><p className="knowledge-import-hint" key={index}>{warning}</p>)}
      {batch ? <p className="knowledge-import-provider">所选文章会发送至 {settings ? `${settings.model} · ${new URL(settings.baseUrl).host}` : "当前对话服务"}。预计 {calls} 次模型请求，包含跨文章归纳。{!available ? " 请先在 API 管理配置并启用对话服务。" : ""}</p> : null}
      {busy==="analyze" && progress ? <div className="knowledge-import-progress" role="status"><span>{progress.stage} · {progress.completed} / {progress.total}</span><progress max={progress.total} value={progress.completed}/><button className="ai-text-button" onClick={()=>void window.nexus!.knowledge.cancelImport(batch!.token).catch(error=>setError(cleanError(error)))}>停止整理</button></div> : null}
    </> : <section className="knowledge-import-review" aria-label="审核个人理解">
      {!preview.entries.length ? <p>这些文章没有形成足够可靠的个人理解，未写入知识库。</p> : <div className="knowledge-import-file-heading"><strong>{preview.entries.length} 条理解</strong><button className="ai-text-button" onClick={()=>setChosen(chosen.length ? [] : preview.entries.map(entry=>entry.id))}>{chosen.length ? "取消选择" : "全部选择"}</button></div>}
      {preview.entries.map(entry=><article className="knowledge-understanding-card" key={entry.id}>
        <div className="knowledge-understanding-heading"><input type="checkbox" aria-label={`保留${entry.title}`} checked={chosen.includes(entry.id)} disabled={!!busy} onChange={event=>setChosen(previous=>event.target.checked?[...previous,entry.id]:previous.filter(id=>id!==entry.id))}/><span>{CATEGORY_NAMES[entry.category]} · {entry.basis==="inferred" ? "模型推断" : "文中明确表达"}</span><small>{entry.previous ? "更新已有理解" : "新理解"}</small></div>
        <input aria-label={`主题：${entry.title}`} value={edits[entry.id].title} maxLength={80} disabled={!!busy} onChange={event=>setEdits(previous=>({...previous,[entry.id]:{...previous[entry.id],title:event.target.value}}))}/>
        <textarea aria-label={`理解：${entry.title}`} rows={4} maxLength={1400} value={edits[entry.id].understanding} disabled={!!busy} onChange={event=>setEdits(previous=>({...previous,[entry.id]:{...previous[entry.id],understanding:event.target.value}}))}/>
        {entry.caution ? <p className="knowledge-import-hint">{entry.caution}</p> : null}
        {entry.previous ? <details><summary>之前的理解</summary><p>{entry.previous}</p></details> : null}
        <details><summary>原文依据 · {entry.citations.length} 处</summary>{entry.citations.map((citation,index)=><blockquote key={index}><small>{batch!.documents.find(doc=>doc.id===citation.sourceId)?.title} · L{citation.startLine}–{citation.endLine}</small>{citation.quote}</blockquote>)}</details>
      </article>)}
    </section>}
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    <footer>{preview ? <><button className="plugin-secondary-button" disabled={!!busy} onClick={()=>{setPreview(null);setError("");}}>返回文章</button><button className="plugin-primary-button" disabled={!!busy || !chosen.length || chosen.some(id=>!edits[id].title.trim() || edits[id].understanding.trim().length<12)} onClick={()=>void save()}>{busy==="save"?"正在保存…":`保存 ${chosen.length} 条理解`}</button></> : <><span>{selected.length ? `已选 ${selected.length} 篇` : ""}</span><button className="plugin-primary-button" disabled={!!busy || !selected.length || !available || calls>33} onClick={()=>void analyze()}>{busy==="pick"?"读取中…":busy==="analyze"?"正在理解…":"开始整理"}</button></>}</footer>
  </dialog>;
}
