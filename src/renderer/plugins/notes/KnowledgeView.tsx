import { useEffect, useMemo, useState } from "react";
import {
  Box,
  ExternalLink,
  Layers2,
  Pencil,
  RefreshCw,
  Search,
  Upload,
} from "lucide-react";
import { KnowledgeCanvas } from "./KnowledgeCanvas";
import { KnowledgeSpace } from "./KnowledgeSpace";
import { KnowledgeWorkbench } from "./KnowledgeWorkbench";
import type { KnowledgeGraph } from "../../../shared/knowledge";
import { useNexusData } from "../../lib/NexusDataContext";
import "./knowledge.css";
import { KnowledgeImportDialog } from "./KnowledgeImportDialog";
import { UnderstandingEvidence } from "./UnderstandingDialog";
import type { UnderstandingDetail } from "../../../shared/knowledge-import";

const EMPTY: KnowledgeGraph = {
  nodes: [],
  links: [],
  mode: "local-vector",
  indexedAt: "",
};
export function KnowledgeView({
  onOpenNote,
}: {
  onOpenNote(id: string): void;
}) {
  const { notesSource, notes } = useNexusData();
  const [spatial, setSpatial] = useState(true);
  const [importOpen,setImportOpen] = useState(false), [mode,setMode] = useState<"understanding" | "all">("understanding"), [detail,setDetail] = useState<UnderstandingDetail | null>(null);
  const [graph, setGraph] = useState<KnowledgeGraph>(EMPTY),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState<string | null>(null),
    [importance, setImportance] = useState(0.5),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  async function refresh() {
    if (!window.nexus) return;
    setLoading(true);
    try {
      setGraph(await window.nexus.knowledge.graph());
      setError("");
    } catch (cause) {
      setError(String(cause));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    let alive = true;
    void window.nexus?.knowledge
      .graph()
      .then((value) => {
        if (alive) setGraph(value);
      })
      .catch((cause) => {
        if (alive) setError(String(cause));
      });
    return () => {
      alive = false;
    };
  }, [notes, notesSource]);
  const visible = useMemo(() => {
    const search = query.toLocaleLowerCase().trim();
    let nodes = graph.nodes;
    if (mode === "understanding") nodes = nodes.filter(node=>node.id.startsWith("understanding:") || node.id.startsWith("memory:"));
    if (search) {
      const ids = new Set(
        nodes
          .filter((node) =>
            `${node.title} ${node.path} ${node.excerpt}`
              .toLocaleLowerCase()
              .includes(search),
          )
          .map((node) => node.id),
      );
      const seeds = new Set(ids);
      for (const link of graph.links)
        if (seeds.has(link.source) || seeds.has(link.target)) {
          ids.add(link.source);
          ids.add(link.target);
        }
      nodes = nodes.filter((node) => ids.has(node.id));
    }
    nodes = [...nodes]
      .sort(
        (a, b) =>
          b.references + b.mentionCount - (a.references + a.mentionCount),
      );
    if (!spatial) nodes = nodes.slice(0, 180);
    const ids = new Set(nodes.map((node) => node.id));
    return {
      ...graph,
      nodes,
      links: graph.links.filter(
        (link) => ids.has(link.source) && ids.has(link.target),
      ),
    };
  }, [graph, query, mode, spatial]);
  const node = graph.nodes.find((value) => value.id === selected);
  useEffect(()=>{let alive=true;setDetail(null);if(node?.id.startsWith("understanding:"))void window.nexus!.knowledge.understanding(node.id).then(value=>{if(alive)setDetail(value);}).catch(()=>undefined);return()=>{alive=false;};},[node?.id,notes]);
  useEffect(() => {
    setImportance(node?.importance ?? 0.5);
  }, [node?.id, node?.importance]);
  async function update(resetMentions = false, personal?: boolean) {
    if (!node) return;
    try {
      setGraph(
        await window.nexus!.knowledge.update({
          id: node.id,
          ...(personal !== undefined ? { personal } : {}),
          ...(resetMentions ? { resetMentions: true } : { importance }),
        }),
      );
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }
  const related = useMemo(() => {
    if (!selected) return [];
    const neighbors = new Set<string>();
    for (const edge of graph.links) {
      if (edge.source === selected) neighbors.add(edge.target);
      if (edge.target === selected) neighbors.add(edge.source);
    }
    return graph.nodes.filter((entry) => neighbors.has(entry.id));
  }, [graph, selected]);
  const isSource = node?.id.startsWith("source:") || node?.id.startsWith("profile:");
  const editLabel = node?.id.startsWith("source:") ? "打开原文" : node?.id.startsWith("profile:")
    ? "查看自述资料" : node?.id.startsWith("understanding:") ? "编辑个人理解" : "编辑对话记忆";
  return (
    <main className="plugin-page knowledge-page">
      <header className="plugin-page-header">
        <h1>AI 知识库</h1>
        <div className="knowledge-toolbar">
          <label>
            <Search size={14} aria-hidden="true" />
            <input type="search" aria-label="搜索知识网" placeholder="搜索"
              value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <button className="knowledge-icon" type="button" aria-label="从文章了解我" title="导入资料"
            onClick={() => setImportOpen(true)}><Upload size={16} /></button>
          <button className="knowledge-icon" type="button" aria-label="刷新知识网" title="刷新" disabled={loading}
            onClick={() => void refresh()}><RefreshCw size={15} className={loading ? "is-spinning" : ""} /></button>
        </div>
      </header>
      <div className="knowledge-scope">
        <div className="knowledge-scope-options" role="group" aria-label="知识范围">
          <button type="button" aria-label="个人理解" aria-pressed={mode === "understanding"}
            onClick={() => { setMode("understanding"); setSelected(null); }}>个人</button>
          <button type="button" aria-label="全部知识与依据" aria-pressed={mode === "all"}
            onClick={() => { setMode("all"); setSelected(null); }}>全部</button>
        </div>
        <button className="knowledge-icon" type="button" aria-pressed={spatial}
          aria-label={spatial ? "切换平面图谱" : "切换立体图谱"}
          title={spatial ? "切换平面图谱" : "切换立体图谱"} onClick={() => setSpatial((value) => !value)}>
          {spatial ? <Layers2 size={15} /> : <Box size={15} />}
        </button>
      </div>
      <KnowledgeWorkbench
        graph={spatial
          ? <KnowledgeSpace graph={visible} selected={selected} onSelect={setSelected} onOpen={onOpenNote} />
          : <KnowledgeCanvas graph={visible} selected={selected} onSelect={setSelected} onOpen={onOpenNote} />}
        node={node}
        excerpt={detail?.entry.understanding ?? node?.excerpt}
        related={related}
        onSelect={setSelected}
        recordAction={node && (
          <button type="button" className="knowledge-icon" aria-label={editLabel} title={editLabel} onClick={() => onOpenNote(node.id)}>
            {isSource ? <ExternalLink size={15} /> : <Pencil size={14} />}
          </button>
        )}
      >
        {node && (
          <>
            {detail && (
              <details key={node.id + "-evidence"} className="knowledge-record-extra">
                <summary>依据</summary>
                <p>{detail.entry.basis === "inferred" ? "模型推断，尚待核实" : "文中明确表达"}</p>
                {detail.entry.caution && <p>{detail.entry.caution}</p>}
                <UnderstandingEvidence detail={detail} />
              </details>
            )}
            <details key={node.id} className="knowledge-record-extra">
              <summary>记录设置</summary>
              <dl className="knowledge-record-stats">
                <div><dt>引用</dt><dd>{node.references}</dd></div>
                <div><dt>来源</dt><dd>{node.backlinks}</dd></div>
                <div><dt>提及</dt><dd>{node.mentionCount}</dd></div>
                <div><dt>检索</dt><dd>{node.retrievalCount}</dd></div>
              </dl>
              {!node.id.startsWith("source:") && (
                <label className="editor-check">
                  <input type="checkbox" checked={node.personal}
                    onChange={(event) => void update(false, event.target.checked)} />
                  作为个人记忆
                </label>
              )}
              <label className="knowledge-importance">
                重要程度 <output>{Math.round(importance * 100)}%</output>
                <input aria-label="重要程度" type="range" min={0} max={1} step={0.05}
                  value={importance} onChange={(event) => setImportance(Number(event.target.value))} />
              </label>
              <div className="knowledge-record-settings-actions">
                <button type="button" onClick={() => void update()}>保存</button>
                <button type="button" onClick={() => void update(true)}>清空提及</button>
              </div>
              {node.mentions.length > 0 && (
                <details className="knowledge-mention-log">
                  <summary>最近提及</summary>
                  {node.mentions.map((entry, index) => (
                    <blockquote key={index}>
                      <time>{new Date(entry.at).toLocaleString("zh-CN")}</time>
                      {entry.text}
                    </blockquote>
                  ))}
                </details>
              )}
            </details>
          </>
        )}
      </KnowledgeWorkbench>
      {error && <p className="form-error" role="alert">{error}</p>}
      {importOpen && <KnowledgeImportDialog hasVault={notesSource?.mode === "obsidian"} onClose={() => setImportOpen(false)} onSaved={() => void refresh()} />}
    </main>
  );
}
