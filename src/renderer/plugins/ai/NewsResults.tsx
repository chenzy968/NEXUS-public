import { useState } from "react";
import { ArrowUpRight, LoaderCircle } from "lucide-react";
import type { NewsResult } from "../../../shared/news";
import { newsError } from "./news-error";
import "./news.css";
export function NewsResults({result}:{result:NewsResult}){
  const [summaryResult,setSummaryResult]=useState<NewsResult|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const current=summaryResult?.id===result.id?summaryResult:result;
  async function summarize(){if(!window.nexus||busy)return;setBusy(true);setError('');try{const updated=await window.nexus.news.summarize(current.id);setSummaryResult(updated);}catch(cause){setError(newsError(cause));}finally{setBusy(false);}}
  async function open(id:string){try{await window.nexus?.news.openArticle({resultId:current.id,articleId:id});}catch(cause){setError(newsError(cause));}}
  return <section className="news-results" aria-label="新闻结果">
    <div className="news-result-meta"><span>{current.industry} · 近 {current.days} 天 · {current.articles.length} 条</span><time dateTime={current.searchedAt}>检索于 {new Date(current.searchedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}</time></div>
    {current.articles.length&&!current.summary?<button className="plugin-secondary-button news-brief-button" disabled={busy} onClick={()=>void summarize()}>{busy?<LoaderCircle size={13} className="is-spinning"/>:null}{busy?'整理中…':'生成简报'}</button>:null}
    {current.summary?<div className="news-brief"><strong>简报</strong><ul>{current.summary.map((bullet,index)=><li key={index}>{bullet.text}<span className="news-citations">{bullet.articleIds.map(id=><button key={id} onClick={()=>void open(id)} aria-label={`简报来源 ${current.articles.findIndex(article=>article.id===id)+1}`}>[{current.articles.findIndex(article=>article.id===id)+1}]</button>)}</span></li>)}</ul><small>由当前对话模型根据标题和来源摘要整理</small></div>:null}
    <ol className="news-list">{current.articles.map((article,index)=><li key={article.id} className="news-article"><span className="news-number">{String(index+1).padStart(2,'0')}</span><div><button className="news-title" onClick={()=>void open(article.id)}>{article.title}<ArrowUpRight size={14}/></button><div className="news-byline"><span>{article.source}</span><time dateTime={article.publishedAt}>{new Date(article.publishedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}</time></div>{article.excerpt?<p className="news-excerpt">{article.excerpt}</p>:null}</div></li>)}</ol>
    {!current.articles.length?<p className="news-empty">当前来源没有匹配的近期新闻。可调整行业关键词，或切换全网检索。</p>:null}
    {current.warnings.length?<details className="news-source-notes"><summary>{current.provider==='feeds'?'公开订阅':'Tavily'} · 来源说明</summary>{current.warnings.map((warning,index)=><p key={index}>{warning}</p>)}</details>:null}
    {error?<p className="form-error" role="alert">{error}</p>:null}
  </section>;
}
