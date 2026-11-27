import { useEffect, useRef, useState } from "react";
import {
  CalendarDays, LayoutDashboard, MoreHorizontal,
  Network, NotebookPen, PanelRightOpen, Pin, PinOff, Settings, Sparkles, Timer, UserRound
} from "lucide-react";
import { parseStudioView, type StudioView } from "../../shared/bridge";

export const workspacePages = {
  ai: { label: "AI 助手", icon: Sparkles },
  schedule: { label: "日程", icon: CalendarDays },
  notes: { label: "笔记", icon: NotebookPen },
  knowledge: { label: "知识库", icon: Network },
  focus: { label: "专注", icon: Timer },
  layout: { label: "布局", icon: LayoutDashboard }
};
const pages = workspacePages;
export type WorkspaceShortcut = keyof typeof pages;
const shortcutsKey = "nexus.workspace-shortcuts.v1";
const defaults: WorkspaceShortcut[] = ["schedule", "notes", "knowledge", "focus"];

function readShortcuts(): WorkspaceShortcut[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(shortcutsKey) ?? "null");
    if (Array.isArray(saved)) {
      return [...new Set(saved.map(parseStudioView).filter((view): view is WorkspaceShortcut => !!view && view !== "ai" && view !== "api"))];
    }
  } catch { /* Fall back to the default shortcuts. */ }
  return defaults;
}

export function WorkspaceSidebar({ active, sideOpen, onToggleSide, onNavigate, onSettings }: {
  active: StudioView;
  sideOpen: boolean;
  onToggleSide(): void;
  onNavigate(view: StudioView): void;
  onSettings(): void;
}) {
  const [shortcuts, setShortcuts] = useState(readShortcuts);
  const [open, setOpen] = useState<"pages" | "account" | null>(null);
  const popover = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !popover.current?.contains(event.target) && !trigger.current?.contains(event.target)) setOpen(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(null);
      trigger.current?.focus();
      event.stopPropagation();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function toggleShortcut(view: WorkspaceShortcut) {
    const next = shortcuts.includes(view) ? shortcuts.filter(item => item !== view) : [...shortcuts, view];
    localStorage.setItem(shortcutsKey, JSON.stringify(next));
    setShortcuts(next);
  }

  function navigate(view: StudioView) {
    setOpen(null);
    onNavigate(view);
  }

  function pageButton(view: WorkspaceShortcut, showLabel = false) {
    const { label, icon: Icon } = pages[view];
    return <button key={view} type="button" className={showLabel ? "workspace-side-button" : "workspace-side-button is-icon"} data-work-target={view} aria-label={label} title={showLabel ? undefined : label} aria-current={active === view ? "page" : undefined} onClick={() => navigate(view)}>
      <Icon size={showLabel ? 16 : 18} />{showLabel && <span>{label}</span>}
    </button>;
  }

  return <aside className="workspace-sidebar">
    <nav className="workspace-side-nav" aria-label="NEXUS 快捷栏">
      {pageButton("ai")}
      {shortcuts.map(view => pageButton(view))}
    </nav>
    <div className="workspace-side-more">
      <button type="button" className="workspace-side-button is-icon" aria-label="更多" title="更多" aria-expanded={open === "pages"} aria-controls="workspace-pages" onClick={event => {
        trigger.current = event.currentTarget;
        setOpen(open === "pages" ? null : "pages");
      }}><MoreHorizontal size={19} /></button>
      {open === "pages" && <div ref={popover} id="workspace-pages" className="workspace-side-popover" aria-label="全部页面">
        <div className="workspace-side-popover-title">全部页面</div>
        {(Object.keys(pages) as WorkspaceShortcut[]).map(view => {
          const pinned = shortcuts.includes(view);
          const PinIcon = pinned ? PinOff : Pin;
          return <div className="workspace-side-page" key={view}>
            {pageButton(view, true)}
            {view !== "ai" && <button type="button" className="workspace-pin-button" aria-label={`${pinned ? "从快捷栏移除" : "添加到快捷栏"}${pages[view].label}`} title={pinned ? "移除快捷方式" : "加入快捷栏"} onClick={() => toggleShortcut(view)}>
              <PinIcon size={14} />
            </button>}
          </div>;
        })}
      </div>}
    </div>
    <button type="button" className="workspace-side-button is-icon workspace-side-toggle" aria-label="右侧栏" title="右侧栏" aria-expanded={sideOpen} aria-controls="right-workspace" onClick={onToggleSide}><PanelRightOpen size={17} /></button>
    <div className="workspace-side-account">
      {open === "account" && <div ref={popover} id="workspace-account" className="workspace-side-popover is-account">
        <button type="button" className="workspace-side-button" onClick={() => { setOpen(null); onSettings(); }}><Settings size={16} /><span>设置</span></button>
      </div>}
      <button type="button" className="workspace-side-button is-icon" aria-label="我的" title="我的" aria-expanded={open === "account"} aria-controls="workspace-account" onClick={event => {
        trigger.current = event.currentTarget;
        setOpen(open === "account" ? null : "account");
      }}><span className="workspace-account-icon"><UserRound size={15} /></span></button>
    </div>
  </aside>;
}
