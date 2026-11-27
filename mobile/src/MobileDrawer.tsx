import { useEffect, useRef, type PointerEvent, type RefObject } from "react";
import { Brain, CalendarDays, NotebookPen, Settings, Sparkles, X } from "lucide-react";
import type { MobilePage } from "../../src/shared/mobile-assistant";
import "./mobile-drawer.css";

const pages = [
  { id: "ai", label: "助手", icon: Sparkles },
  { id: "schedule", label: "日程", icon: CalendarDays },
  { id: "notes", label: "笔记", icon: NotebookPen },
  { id: "knowledge", label: "记忆", icon: Brain },
] as const;

interface Drag {
  pointer: number;
  x: number;
  y: number;
  started: number;
  captured: boolean;
}

export function useDrawerSwipe(open: boolean, enabled: boolean, onChange: (open: boolean) => void) {
  const surface = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<Drag | null>(null);

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    if (!enabled || !event.isPrimary || event.button !== 0 || document.querySelector("dialog[open]")) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (open) {
      if (!panel.current?.contains(target)) return;
    } else {
      const { left, width } = event.currentTarget.getBoundingClientRect();
      if (event.clientX - left > Math.min(104, width * 0.26) ||
        target.closest(".mobile-week, .composer, .reply-text, .ai-assistant-trigger, input, textarea, select, [contenteditable]")) return;
    }
    drag.current = {pointer:event.pointerId, x:event.clientX, y:event.clientY, started:performance.now(), captured:false};
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const start = drag.current;
    const layer = surface.current;
    if (!start || !layer || start.pointer !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.captured) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { drag.current = null; return; }
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
      if (open ? dx > 0 : dx < 0) { drag.current = null; return; }
      start.captured = true;
      layer.dataset.dragging = "true";
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const progress = (open ? 1 : 0) + dx / (panel.current?.offsetWidth || 280);
    layer.style.setProperty("--drawer-progress", String(Math.min(1, Math.max(0, progress))));
  }

  function finish(event: PointerEvent<HTMLElement>, cancelled = false) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId) return;
    drag.current = null;
    if (!start.captured || !surface.current) return;
    const distance = event.clientX - start.x;
    const speed = Math.abs(distance) / Math.max(1, performance.now() - start.started);
    const width = panel.current?.offsetWidth || 280;
    const crosses = Math.abs(distance) > width * 0.28 || (Math.abs(distance) > 32 && speed > 0.3);
    if (!cancelled && crosses && (open ? distance < 0 : distance > 0)) onChange(!open);
    delete surface.current.dataset.dragging;
    surface.current.style.removeProperty("--drawer-progress");
  }

  return {
    surface, panel,
    handlers: {
      onPointerDownCapture:onPointerDown,
      onPointerMoveCapture:onPointerMove,
      onPointerUpCapture:finish,
      onPointerCancelCapture:(event: PointerEvent<HTMLElement>) => finish(event, true),
      onLostPointerCapture:(event: PointerEvent<HTMLElement>) => {
        if (event.target === event.currentTarget) finish(event, true);
      },
    },
  };
}

export function MobileDrawer({ open, tab, surface, panel, onClose, onNavigate, onSettings }: {
  open: boolean;
  tab: MobilePage;
  surface: RefObject<HTMLDivElement | null>;
  panel: RefObject<HTMLElement | null>;
  onClose(): void;
  onNavigate(page: MobilePage): void;
  onSettings(): void;
}) {
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>("[aria-current=page]")?.focus({preventScroll:true});
  }, [open, panel]);

  return <div className="mobile-drawer-layer" ref={surface} data-open={open || undefined}>
    <div className="mobile-drawer-scrim" aria-hidden="true" onClick={onClose} />
    <aside id="mobile-drawer" ref={panel} className="mobile-drawer" role="dialog" aria-modal={open || undefined}
      aria-label="导航" aria-hidden={!open} inert={!open}
      onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); onClose(); }
        if (event.key !== "Tab") return;
        const controls = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}>
      <header className="mobile-drawer-head">
        <strong>NEXUS</strong>
        <button className="icon" type="button" aria-label="关闭导航" onClick={onClose}><X size={21} /></button>
      </header>
      <nav className="mobile-drawer-pages" aria-label="主导航">
        {pages.map(({id, label, icon:Icon}) => <button key={id} type="button" data-tab={id}
          aria-current={tab === id ? "page" : undefined} onClick={() => onNavigate(id)}>
          <Icon size={20} aria-hidden="true" /><span>{label}</span>
        </button>)}
      </nav>
      <footer className="mobile-drawer-footer">
        <button type="button" onClick={onSettings}><Settings size={20} aria-hidden="true" /><span>设置</span></button>
      </footer>
    </aside>
  </div>;
}
