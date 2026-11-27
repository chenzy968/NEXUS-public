import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import {
  migrateLayoutDocument,
  type LayoutDocument,
  type SurfaceId
} from "../shared/layout";
import { IslandSurface } from "./plugins/island/IslandSurface";
import { AssistantStatusOverlay } from "./AssistantStatusOverlay";
import { createDefaultLayout } from "../shared/layout-presets";
import { constrainLayoutToWidgets } from "./lib/constrainLayout";
import { useNexusData } from "./lib/NexusDataContext";
import { pluginsForRuntime, widgetsForRuntime } from "./plugins/registry";
import { useDesktopOverlay } from "./lib/useDesktopOverlay";
import { islandAppearance } from "../shared/island-appearance";
import "./overlay.css";

export function OverlayApp() {
  const { forgePlugins } = useNexusData();
  const { snapshot: desktop } = useDesktopOverlay();
  const mode = desktop?.settings.mode ?? "island";
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const runtimeWidgetMap = useMemo(
    () =>
      new Map(
        widgetsForRuntime(pluginsForRuntime(forgePlugins)).map((widget) => [
          widget.id,
          widget
        ])
      ),
    [forgePlugins]
  );
  const [layout, setLayout] = useState<LayoutDocument | null>(null);
  const [surface, setSurface] = useState<SurfaceId>("compact");
  const [leaving, setLeaving] = useState(false);
  const [surfaceHidden, setSurfaceHidden] = useState(false);
  const [entered, setEntered] = useState(false);
  const surfaceRef = useRef<SurfaceId>("compact");
  const transitionId = useRef(0), transitioning = useRef(false);
  const presentationView = mode === "assistant" ? "compact" : surface;
  const islandRef = useRef<HTMLDivElement>(null);
  const assistantPanelRef = useRef<HTMLElement>(null);
  const assistantPointerHeld = useRef(false);
  const pointerPassthroughRef = useRef<boolean | null>(null);

  function commitSurface(next: SurfaceId) { if(surfaceRef.current!==next)setEntered(false);surfaceRef.current = next; setSurface(next); }
  function cancelTransition() { transitionId.current++; transitioning.current = false; setLeaving(false); setSurfaceHidden(false); }
  async function changeSurface(next: SurfaceId) {
    const id = ++transitionId.current;
    const target = modeRef.current;
    if (!layout || !window.nexus) { commitSurface(next); return; }
    if (target === "assistant") {
      commitSurface(next);
      if (next === "expanded") void window.nexus.overlay.focus();
      return;
    }
    transitioning.current = true;
    if (next !== surfaceRef.current && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setLeaving(true);
      await new Promise(resolve => setTimeout(resolve, 140));
    }
    if (id !== transitionId.current) return;
    try {
      // Keep the old content faded out until the native viewport has its new size.
      if (next !== surfaceRef.current) flushSync(() => setSurfaceHidden(true));
      const ready = await window.nexus.overlay.present({target,view:next,compact:{width:layout.compact.canvas.width,height:layout.compact.canvas.height},expanded:{width:layout.expanded.canvas.width,height:layout.expanded.canvas.height}});
      for (let attempt = 0; attempt < 40 && (Math.abs(innerWidth-ready.frame.bounds.width)>2 || Math.abs(innerHeight-ready.frame.bounds.height)>2); attempt++) await new Promise(resolve=>setTimeout(resolve,8));
      if (id !== transitionId.current || ready.settings.mode !== target) return;
      transitioning.current = false;
      flushSync(() => { setLeaving(false); setSurfaceHidden(false); commitSurface(next); });
      if (next === "expanded") void window.nexus.overlay.focus();
    } catch (error) {
      if (id === transitionId.current) { transitioning.current = false; setLeaving(false); setSurfaceHidden(false); }
      console.warn("Unable to change overlay surface", error);
    }
  }

  function pointerPassthrough(ignore: boolean) {
    if (pointerPassthroughRef.current === ignore) return;
    pointerPassthroughRef.current = ignore;
    window.nexus?.overlay.setPointerPassthrough(ignore);
  }

  useEffect(() => {
    if (surface !== "compact") return;
    if (mode === "assistant" && !islandRef.current?.querySelector(".assistant-status-tab:hover")) pointerPassthrough(true);
    void window.nexus?.overlay.releaseFocus();
  }, [mode, surface]);
  useEffect(() => {
    cancelTransition();
    setEntered(false);
    commitSurface("compact");
    pointerPassthroughRef.current = null;
    return () => {
      transitionId.current++;
    };
  }, [mode]);

  useEffect(() => {
    let cancelled = false;
    let changed = false;
    void window.nexus?.layout.load("island").then(value => {
      if (cancelled || changed) return;
      setLayout(value === null ? createDefaultLayout() : constrainLayoutToWidgets(migrateLayoutDocument(value), runtimeWidgetMap));
    }).catch(() => {
      if (!cancelled && !changed) setLayout(createDefaultLayout());
    });
    const unsubscribe = window.nexus?.layout.onChanged((value,scope) => {
      if (scope !== "island") return;
      try {
        const document = constrainLayoutToWidgets(migrateLayoutDocument(value), runtimeWidgetMap);
        changed = true;
        setLayout(document);
      } catch {
        // Ignore malformed updates; the last valid layout stays rendered.
      }
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [runtimeWidgetMap]);

  useEffect(() => {
    if (!layout || transitioning.current) return;
    void window.nexus?.overlay.present({target:mode,view:presentationView, compact: {width:layout.compact.canvas.width,height:layout.compact.canvas.height}, expanded: {width:layout.expanded.canvas.width,height:layout.expanded.canvas.height} }).catch(console.warn);
  }, [layout, presentationView, mode]);

  useEffect(() => {
    if (!layout) return;
    // An occluded transparent window can pause its animation clock. Always settle
    // finite entrance animations and repaint once, without a permanent polling loop.
    const timer = setTimeout(() => {
      flushSync(() => setEntered(true));
      if (!transitioning.current) void window.nexus?.overlay.present({target:mode,view:presentationView,compact:{width:layout.compact.canvas.width,height:layout.compact.canvas.height},expanded:{width:layout.expanded.canvas.width,height:layout.expanded.canvas.height}}).catch(console.warn);
    },220);
    return () => clearTimeout(timer);
  },[layout,presentationView,mode]);

  useEffect(() => {
    function onMouseMove(event: MouseEvent) {
      if (assistantPointerHeld.current) return;
      const assistant = modeRef.current === "assistant";
      const element = assistant ? assistantPanelRef.current : islandRef.current;
      const bounds = element?.inert ? null : element?.getBoundingClientRect();
      const insideIsland = bounds && event.clientX >= bounds.left && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
      const insideNotch = assistant && document.elementFromPoint(event.clientX, event.clientY)?.closest(".assistant-status-tab");
      pointerPassthrough(!insideIsland && !insideNotch);
    }

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMouseMove);
  }, []);

  useEffect(() => {
    return window.nexus?.overlay.onCollapse(() => {
      void changeSurface("compact");
    });
  }, [layout, mode]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.isComposing) void changeSurface("compact");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [layout, mode]);

  if (!layout || !desktop) return null;
  const frame = desktop.frame;
  const current = layout[surface];
  const anchored = (rect: {x:number;y:number}, scale=1): CSSProperties => ({position:"absolute",left:rect.x,top:rect.y,transform:`scale(${scale})`,transformOrigin:"top left"});
  const activate = () => void changeSurface("expanded");

  return (
    <div
      data-layout-target="island"
      data-assistant-theme={mode === "assistant" ? desktop.settings.assistantTheme : undefined}
      className={`overlay-root ${mode === "island" ? "is-island" : "is-assistant"} ${entered ? "is-settled" : ""}`}
      onClick={(event) => {
        if (
          mode === "island" && surface === "expanded" &&
          !(event.target as HTMLElement).closest(".island-surface")
        ) {
          void changeSurface("compact");
        }
      }}
    >
      {mode === "assistant"
        ? <AssistantStatusOverlay frame={frame} activity={desktop.assistantActivity} expanded={surface === "expanded"}
          barRef={islandRef} panelRef={assistantPanelRef} pointerHeld={assistantPointerHeld}
          onToggle={() => void changeSurface(surfaceRef.current === "expanded" ? "compact" : "expanded")} />
        : <div ref={islandRef} className="overlay-island-anchor" style={{...anchored(frame.bar,frame.barScale),width:current.canvas.width,height:current.canvas.height,color:islandAppearance(current.canvas).ink}}>
        <div key={surface} style={{visibility:surfaceHidden?"hidden":"visible"}} className={`overlay-surface-shell ${leaving ? "is-leaving" : ""}`}>
        <IslandSurface
          surface={surface}
          overlayTarget="island"
          layout={current}
          editMode={false}
          showGrid={false}
          selectedItemId={null}
          onSelectItem={() => {}}
          onChangeRect={() => {}}
          onBeginTransaction={() => {}}
          widgetMap={runtimeWidgetMap}
          onCompactActivate={activate}
        />
        </div>
      </div>}
    </div>
  );
}
