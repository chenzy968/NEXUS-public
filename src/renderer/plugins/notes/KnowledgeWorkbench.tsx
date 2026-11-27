import type { ReactNode } from "react";
import { ArrowUpRight, Network } from "lucide-react";
import type { KnowledgeNode } from "../../../shared/knowledge";
import { displaySpaceDate, recordedDay } from "../../../shared/knowledge-space";
import "./knowledge-workbench.css";

export function KnowledgeWorkbench({
  graph, node, excerpt, related, onSelect, recordAction, children,
}: {
  graph: ReactNode;
  node?: KnowledgeNode;
  excerpt?: string;
  related: KnowledgeNode[];
  onSelect: (id: string) => void;
  recordAction?: ReactNode;
  children?: ReactNode;
}) {
  const day = recordedDay(node?.recordedAt);
  return (
    <div className="knowledge-workbench">
      {graph}
      <aside className="knowledge-record" aria-label="节点详情">
        {node ? (
          <>
            <div className="knowledge-record-heading">
              <div>
                {day !== null && <time dateTime={node.recordedAt}>{displaySpaceDate(day)}</time>}
                <h2>{node.title}</h2>
              </div>
              {recordAction}
            </div>
            {(excerpt ?? node.excerpt) && <p className="knowledge-record-excerpt">{excerpt ?? node.excerpt}</p>}
            {!!related.length && (
              <section className="knowledge-record-related" aria-label="关联节点">
                <h3>关联</h3>
                {related.map((item) => <button key={item.id} type="button" onClick={() => onSelect(item.id)}>
                  <span>{item.title}</span><ArrowUpRight size={12} aria-hidden="true" />
                </button>)}
              </section>
            )}
            {children}
          </>
        ) : (
          <div className="knowledge-record-empty"><Network size={16} aria-hidden="true" /><span>点选节点查看记录</span></div>
        )}
      </aside>
    </div>
  );
}
