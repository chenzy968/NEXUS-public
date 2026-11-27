import type { ReactNode } from "react";
import { X } from "lucide-react";
import { workspacePages, type WorkspaceShortcut } from "./WorkspaceSidebar";
import "./right-workspace.css";

export type RightPage = WorkspaceShortcut | "quote" | "pages";

const choices = Object.entries(workspacePages) as [WorkspaceShortcut, typeof workspacePages[WorkspaceShortcut]][];

export function RightWorkspace({ page, hasQuote, onNavigate, onClose, children }: {
  page: RightPage | null;
  hasQuote: boolean;
  onNavigate(view: RightPage): void;
  onClose(): void;
  children: ReactNode;
}) {
  return (
    <aside id="right-workspace" className="right-workspace" aria-label="右侧栏" hidden={!page}>
      <header className="right-workspace-header" data-side-target={page ?? undefined}>
        <select aria-label="侧栏页面" value={page ?? "pages"} onChange={event => onNavigate(event.target.value as RightPage)}>
          <option value="pages">侧栏页面</option>
          {choices.map(([view, { label }]) => <option key={view} value={view}>{view === "ai" ? "AI 对话" : label}</option>)}
          {hasQuote && <option value="quote">选文追问</option>}
        </select>
        <button type="button" className="icon-button" aria-label="关闭右侧栏" title="关闭侧栏" onClick={onClose}><X size={16} /></button>
      </header>
      <div className="right-workspace-body">
        {page === "pages" && <nav className="right-page-list" aria-label="可在侧栏打开的页面">
          {choices.map(([view, { label, icon: Icon }]) => (
            <button key={view} type="button" onClick={() => onNavigate(view)}><Icon size={17} />{view === "ai" ? "AI 对话" : label}</button>
          ))}
          {hasQuote && <button type="button" onClick={() => onNavigate("quote")}>选文追问</button>}
        </nav>}
        {children}
      </div>
    </aside>
  );
}
