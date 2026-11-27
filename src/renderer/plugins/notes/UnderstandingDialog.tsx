import { useEffect, useRef, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import type { UnderstandingDetail } from "../../../shared/knowledge-import";
import { CATEGORY_NAMES } from "./KnowledgeImportDialog";
import "./knowledge-import.css";

export function UnderstandingEvidence({ detail }: { detail: UnderstandingDetail }) {
  const [error,setError] = useState("");
  return <div className="understanding-evidence"><h3>来源与依据</h3>{detail.sources.map(source=><section key={source.id}><button className="ai-text-button" onClick={()=>void window.nexus!.knowledge.openSource(source.id).catch(()=>setError("原文无法打开，可能已移动；已保存的依据仍可查看。"))}><ExternalLink size={12}/>{source.title}</button><small>取自 {new Date(source.importedAt).toLocaleDateString("zh-CN")} 的原文版本</small>{detail.entry.citations.filter(ref=>ref.sourceId===source.id).map((ref,index)=><blockquote key={index}><small>L{ref.startLine}–{ref.endLine}</small>{ref.quote}</blockquote>)}</section>)}{error ? <p role="status">{error}</p> : null}</div>;
}
export function UnderstandingDialog({id,onClose}:{id:string;onClose():void}) {
  const ref = useRef<HTMLDialogElement>(null), [detail,setDetail] = useState<UnderstandingDetail|null>(null), [title,setTitle] = useState(""), [body,setBody] = useState(""), [error,setError] = useState(""), [busy,setBusy] = useState(false), [confirmDelete,setConfirmDelete] = useState(false);
  useEffect(()=>{let alive=true;ref.current!.showModal();void window.nexus!.knowledge.understanding(id).then(value=>{if(!alive)return;if(!value){setError("这条理解已不存在。");return;}setDetail(value);setTitle(value.entry.title);setBody(value.entry.understanding);}).catch(()=>setError("无法读取这条理解。"));return()=>{alive=false;ref.current?.close();};},[id]);
  async function save(){setBusy(true);setError("");try{await window.nexus!.knowledge.editUnderstanding({id,title,understanding:body});onClose();}catch{setError("保存失败，请检查内容后重试。");}finally{setBusy(false);}}
  async function remove(){setBusy(true);try{await window.nexus!.knowledge.deleteUnderstanding(id);onClose();}catch{setError("删除失败，原记录已保留。");}finally{setBusy(false);}}
  return <dialog ref={ref} className="knowledge-import-dialog understanding-dialog" aria-labelledby="understanding-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}><header><h2 id="understanding-title">个人理解</h2><button className="icon-button" aria-label="关闭个人理解" disabled={busy} onClick={onClose}><X size={18}/></button></header>{detail ? <>
    <p className="knowledge-import-hint">{CATEGORY_NAMES[detail.entry.category]} · {detail.entry.basis==="inferred"?"模型推断，尚待核实":"文中明确表达"}</p>
    <label>主题<input aria-label="理解主题" value={title} maxLength={80} disabled={busy} onChange={event=>setTitle(event.target.value)}/></label><label>我的理解<textarea aria-label="个人理解正文" rows={5} value={body} maxLength={1400} disabled={busy} onChange={event=>setBody(event.target.value)}/></label>
    {detail.entry.caution ? <p className="knowledge-import-hint">适用范围与保留：{detail.entry.caution}</p> : null}
    <UnderstandingEvidence detail={detail}/>
    {detail.entry.history.length ? <details><summary>之前的理解</summary>{detail.entry.history.map((entry,index)=><blockquote key={index}><small>{new Date(entry.at).toLocaleDateString("zh-CN")}</small>{entry.understanding}</blockquote>)}</details> : null}
    <footer>{confirmDelete ? <><span>删除理解，保留原文。</span><button className="ai-text-button" disabled={busy} onClick={()=>setConfirmDelete(false)}>取消</button><button className="plugin-secondary-button" disabled={busy} onClick={()=>void remove()}>确认删除</button></> : <><button className="ai-text-button" disabled={busy} onClick={()=>setConfirmDelete(true)}>删除这条理解</button><button className="plugin-primary-button" disabled={busy || !title.trim() || body.trim().length<12} onClick={()=>void save()}>保存修改</button></>}</footer>
  </> : null}{error ? <p className="form-error" role="alert">{error}</p> : null}</dialog>;
}
