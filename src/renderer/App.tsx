import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Download,
  LayoutGrid,
  PanelTopOpen,
  PencilRuler,
  Redo2,
  RotateCcw,
  Undo2,
  Upload
} from "lucide-react";
import {
  clampRect,
  contentHeight,
  contentWidth,
  findFreeRect,
  getSurface,
  migrateLayoutDocument,
  rectsOverlap,
  sanitizeSurface,
  type CanvasSettings,
  type GridRect,
  type LayoutItem,
  type SurfaceId,
  type LayoutTarget,
  type TypographyStyle
} from "../shared/layout";
import { IslandSurface } from "./plugins/island/IslandSurface";
import { constrainLayoutToWidgets } from "./lib/constrainLayout";
import { WorkspaceTransition } from "./components/WorkspaceTransition";
import { WorkspaceSidebar } from "./components/WorkspaceSidebar";
import { RightWorkspace, type RightPage } from "./components/RightWorkspace";
import { AssistantWorkFlight, workStops, type WorkJourney } from "./components/AssistantWorkFlight";
import type { AiChatResult } from "../shared/domain";
import type { SettingsPage } from "./components/SettingsPanel";
import type { VoiceShortcutInput, VoiceShortcutState } from "../shared/voice-shortcut";
import type { AssistantExecutionMode } from "../shared/assistant-execution";
import { useLayoutStore } from "./lib/useLayoutStore";
import {
  pluginsForRuntime,
  widgetsForRuntime
} from "./plugins/registry";
import { StudioPanel } from "./plugins/studio/StudioPanel";
import { createDefaultLayout } from "../shared/layout-presets";
import { validateTargetLayout } from "../shared/taskbar-layout";
import { parseStudioView, type StudioView } from "../shared/bridge";
import { useNexusData } from "./lib/NexusDataContext";
import { useAppearanceReady, hasConfiguredTheme } from "./lib/ThemeContext";
import { PROFILE_INTRO_KEY, initialProfileIntro } from "../shared/profile-flow";
import wordmark from "./assets/nexus-wordmark.png";
import "./layout-editor.css";
import "./workspace-sidebar.css";

const NotesView = lazy(() => import("./plugins/notes/NotesView").then(m => ({ default: m.NotesView })));
const ScheduleView = lazy(() => import("./plugins/schedule/ScheduleView").then(m => ({ default: m.ScheduleView })));
const AiView = lazy(() => import("./plugins/ai/AiView").then(m => ({ default: m.AiView })));
const FollowUpPanel = lazy(() => import("./plugins/ai/FollowUpPanel").then(m => ({ default: m.FollowUpPanel })));
const FocusView = lazy(() => import("./plugins/focus/FocusView").then(m => ({ default: m.FocusView })));
const KnowledgeView = lazy(() => import("./plugins/notes/KnowledgeView").then(m => ({ default: m.KnowledgeView })));
const UnderstandingDialog = lazy(() => import("./plugins/notes/UnderstandingDialog").then(m => ({ default: m.UnderstandingDialog })));
const KnowledgeRecordDialog = lazy(() => import("./plugins/notes/KnowledgeRecordDialog").then(m => ({ default: m.KnowledgeRecordDialog })));
const MobileSyncPanel = lazy(() => import("./components/MobileSyncPanel").then(m => ({ default: m.MobileSyncPanel })));
const SettingsPanel = lazy(() => import("./components/SettingsPanel").then(m => ({ default: m.SettingsPanel })));
const ProfileQuestionnaire = lazy(() => import("./plugins/notes/ProfileQuestionnaire").then(m => ({ default: m.ProfileQuestionnaire })));
const VoiceShortcutSetup = lazy(() => import("./components/VoiceShortcutSetup").then(m => ({ default: m.VoiceShortcutSetup })));
const AssistantExecutionSetup = lazy(() => import("./components/AssistantExecutionSettings").then(m => ({ default: m.AssistantExecutionSetup })));
const voiceGuideKey = "nexus.voice-guide.v1";

export function App() {
  const { forgePlugins, refreshNotes } = useNexusData();
  const appearanceReady = useAppearanceReady();
  const [introState, setIntroState] = useState(() => initialProfileIntro(localStorage.getItem(PROFILE_INTRO_KEY), hasConfiguredTheme()));
  const [profileOpen, setProfileOpen] = useState(false);
  const [settingsPage, setSettingsPage] = useState<SettingsPage | null>(() =>
    new URLSearchParams(window.location.search).get("view") === "api" ? "api" : null
  );
  const [syncOpen,setSyncOpen]=useState(false);
  const [executionMode, setExecutionMode] = useState<AssistantExecutionMode | null>();
  const [voiceShortcut, setVoiceShortcut] = useState<VoiceShortcutState | null>(null);
  const [voiceRequest, setVoiceRequest] = useState(0);
  const [guideRequest, setGuideRequest] = useState(0);
  const [voiceGuide, setVoiceGuide] = useState(() => localStorage.getItem(voiceGuideKey) !== "seen");
  const executionSetup = executionMode === null && appearanceReady && introState === "handled" && !profileOpen && !settingsPage && !syncOpen;
  const shortcutSetup = voiceGuide && appearanceReady && introState === "handled" && !profileOpen && !settingsPage && !!voiceShortcut && executionMode !== undefined && !executionSetup;
  function completeVoiceGuide() {
    localStorage.setItem(voiceGuideKey, "seen");
    setVoiceGuide(false);
  }
  useEffect(() => {
    void window.nexus?.voice.getShortcut().then(setVoiceShortcut).catch(console.warn);
    void window.nexus?.ai.getExecutionMode().then(setExecutionMode).catch(() => setExecutionMode(null));
  }, []);
  async function saveExecutionMode(mode: AssistantExecutionMode) {
    if (!window.nexus) throw new Error("请在桌面版中修改执行方式。");
    setExecutionMode(await window.nexus.ai.setExecutionMode(mode));
  }
  async function saveVoiceShortcut(input: VoiceShortcutInput) {
    if (!window.nexus) throw new Error("请在桌面版中设置快捷键。");
    setVoiceShortcut(await window.nexus.voice.saveShortcut(input));
  }
  useEffect(() => { localStorage.setItem(PROFILE_INTRO_KEY, introState); if (introState === "pending" && appearanceReady) setProfileOpen(true); }, [introState, appearanceReady]);
  function closeProfile() { setProfileOpen(false); setIntroState("handled"); localStorage.setItem(PROFILE_INTRO_KEY, "handled"); }
  const editorTarget: LayoutTarget = "island";
  const {
    layout,
    saveState,
    historyState,
    updateLayout,
    updateSurface,
    beginTransaction,
    undo,
    redo,
    reset,
    flush
  } = useLayoutStore(editorTarget);
  const [activeSurface, setActiveSurface] = useState<SurfaceId>("compact");
  const [activeView, setActiveView] = useState<Exclude<StudioView, "api">>(() => {
    const requested = parseStudioView(new URLSearchParams(window.location.search).get("view"))
      ?? parseStudioView(window.localStorage.getItem("nexus.studioView"));
    return requested === "api" || !requested ? "ai" : requested;
  });
  const [editMode, setEditMode] = useState(true);
  useEffect(() => {
    const voice = window.nexus?.voice;
    if (!voice) return;
    async function consumeShortcut() {
      if (!(await voice!.consumeShortcut())) return;
      if (document.querySelector("dialog[data-voice-guide][open]")) {
        setGuideRequest(current => current + 1);
        return;
      }
      if (document.querySelector("dialog[open]")) return;
      setActiveView("ai");
      setVoiceRequest(current => current + 1);
    }
    const receive = () => { void consumeShortcut().catch(console.warn); };
    const unsubscribe = voice.onShortcut(receive);
    receive();
    return unsubscribe;
  }, []);
  const [assistantVisited, setAssistantVisited] = useState(activeView === "ai");
  const [sidePage, setSidePage] = useState<RightPage | null>(null);
  const [sideChatVisited, setSideChatVisited] = useState(false);
  const [sideNotesVisited, setSideNotesVisited] = useState(false);
  const [sideQuote, setSideQuote] = useState("");
  const [sideItem, setSideItem] = useState<string | undefined>();
  const lastSidePage = useRef<RightPage>("pages");
  const sidePageRef = useRef(sidePage);
  sidePageRef.current = sidePage;
  const [flight, setFlight] = useState<{ journey: WorkJourney; origin: "main" | "side" } | null>(null);
  const endFlight = useCallback((journey: WorkJourney) => {
    setFlight(current => current?.journey === journey ? null : current);
  }, []);

  function openSide(view: RightPage, item?: string) {
    lastSidePage.current = view;
    setSidePage(view);
    setSideItem(item);
    if (view === "ai") setSideChatVisited(true);
    if (view === "notes") setSideNotesVisited(true);
  }
  function openSideQuote(quote: string) { setSideQuote(quote); openSide("quote"); }
  function navigateSide(view: StudioView | "settings") {
    if (view === "settings" || view === "api") navigate(view);
    else openSide(view);
  }
  function showAssistantWork(result: AiChatResult, origin: "main" | "side") {
    const stops = workStops(result);
    if (!stops.length) return;
    const source = origin === "main"
      ? document.querySelector('[data-work-source="main"] .ai-assistant-position')
      : document.querySelector('.right-workspace-header');
    const bounds = source?.getBoundingClientRect();
    const start = bounds?.width ? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 } : { x: 90, y: 44 };
    const first = stops[0];
    if (origin === "main" && !sidePageRef.current && !result.navigation &&
      (first.page === "schedule" || first.page === "notes" || first.page === "knowledge" || first.page === "focus")) {
      openSide(first.page, first.itemId);
    }
    setFlight({ origin, journey: { start, stops } });
  }
  useEffect(() => {
    if (activeView === "ai") setAssistantVisited(true);
  }, [activeView]);
  function navigate(view: StudioView | "settings") {
    if (view === "settings" || view === "api") {
      setSettingsPage(view === "api" ? "api" : "general");
      return;
    }
    setActiveView(view);
  }
  const [noteToOpen, setNoteToOpen] = useState<string | undefined>();
  const [understandingToOpen,setUnderstandingToOpen] = useState<string | null>(null);
  const [recordToOpen,setRecordToOpen] = useState<string | null>(null);
  function openKnowledgeNote(id: string, inSide = false) {
    if (id.startsWith("understanding:")) { setUnderstandingToOpen(id); return; }
    if (id.startsWith("profile:") || id.startsWith("memory:")) { setRecordToOpen(id); return; }
    if (id.startsWith("source:")) { void window.nexus!.knowledge.openSource(id.slice(7)).catch(()=>setNotice("原文无法打开，可能已移动。")); return; }
    if (inSide) openSide("notes", id);
    else { setNoteToOpen(id); setActiveView("notes"); }
  }
  const [previewOpen, setPreviewOpen] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedTypographySlotId, setSelectedTypographySlotId] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const visibleSurface: SurfaceId = editMode
    ? activeSurface
    : previewOpen
      ? "expanded"
      : "compact";

  const activeLayout = layout ? getSurface(layout, visibleSurface) : null;
  const previewScale = 1;
  const runtimePlugins = useMemo(
    () => pluginsForRuntime(forgePlugins),
    [forgePlugins]
  );
  const runtimeWidgets = useMemo(
    () => widgetsForRuntime(runtimePlugins),
    [runtimePlugins]
  );
  const runtimeWidgetMap = useMemo(
    () => new Map(runtimeWidgets.map((widget) => [widget.id, widget])),
    [runtimeWidgets]
  );
  const availableWidgets = useMemo(
    () => widgetsForRuntime(runtimePlugins, activeSurface,editorTarget),
    [activeSurface, runtimePlugins,editorTarget]
  );

  useEffect(() => {
    if (!activeLayout) return;
    if (selectedItemId && !activeLayout.items.some((item) => item.instanceId === selectedItemId)) {
      setSelectedItemId(null);
      setSelectedTypographySlotId(null);
      setSelectedTypographySlotId(null);
    }
  }, [activeLayout, selectedItemId]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    window.localStorage.setItem("nexus.studioView", activeView);
  }, [activeView]);
  useEffect(() => window.nexus?.studio.onEditLayout(openLayoutEditor), []);

  useEffect(() => {
    const unsubscribe = window.nexus?.studio.onNavigate((view) => {
      const next = parseStudioView(view) ?? "layout";
      if (next === "ai") setSettingsPage(null);
      navigate(next);
      setSelectedItemId(null);
      setSelectedTypographySlotId(null);
    });
    return () => unsubscribe?.();
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if ((target?.closest("#right-workspace") ? sidePage : activeView) !== "layout") return;
      const isFormField = Boolean(
        target?.closest("input, textarea, select, [contenteditable='true']")
      );

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (isFormField || !layout) return;
      if (event.key === "Escape") {
        if (selectedItemId) selectItem(null);
        else if (!editMode && previewOpen) setPreviewOpen(false);
        return;
      }

      if (!editMode) return;
      const surfaceLayout = getSurface(layout, activeSurface);
      const selected = surfaceLayout.items.find((item) => item.instanceId === selectedItemId);

      if ((event.key === "Delete" || event.key === "Backspace") && selected) {
        event.preventDefault();
        removeItem(selected.instanceId);
        return;
      }

      if (!selected || !selectedItemId) return;
      const direction =
        event.key === "ArrowLeft"
          ? { x: -1, y: 0 }
          : event.key === "ArrowRight"
            ? { x: 1, y: 0 }
            : event.key === "ArrowUp"
              ? { x: 0, y: -1 }
              : event.key === "ArrowDown"
                ? { x: 0, y: 1 }
                : null;
      if (!direction) return;

      event.preventDefault();
      beginTransaction();
      const step = surfaceLayout.canvas.gridSize;
      onChangeRect(selected.instanceId, {
        ...selected.rect,
        x: selected.rect.x + direction.x * step,
        y: selected.rect.y + direction.y * step
      });
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (!layout || !activeLayout) {
    return (
      <div className="loading-screen">
        <span className="brand-mark" />
        <p>正在装载 NEXUS Core…</p>
      </div>
    );
  }

  const currentSurface = getSurface(layout, activeSurface);

  function selectItem(instanceId: string | null) {
    setSelectedItemId(instanceId);
    setSelectedTypographySlotId(null);
  }

  function onCanvasChange(patch: Partial<CanvasSettings>) {
    const minimumWidth = Math.max(200, contentWidth(currentSurface.items));
    const minimumHeight = Math.max(32, contentHeight(currentSurface.items));
    const nextCanvas = {
      ...currentSurface.canvas,
      ...patch,
      width: Math.max(patch.width ?? currentSurface.canvas.width, minimumWidth),
      height: Math.max(patch.height ?? currentSurface.canvas.height, minimumHeight)
    };
    const nextItems = currentSurface.items.map((item) => ({
      ...item,
      rect: clampRect(item.rect, nextCanvas)
    }));
    const candidate = sanitizeSurface({
      canvas: nextCanvas,
      items: nextItems
    });
    updateSurface(activeSurface, candidate);
  }

  function onChangeRect(instanceId: string, rect: GridRect) {
    const candidateItems = currentSurface.items.map((item) =>
      item.instanceId === instanceId
        ? {
            ...item,
            rect: clampRect(rect, currentSurface.canvas)
          }
        : item
    );

    if (!currentSurface.canvas.allowOverlap) {
      const moving = candidateItems.find((item) => item.instanceId === instanceId);
      if (
        moving &&
        candidateItems.some(
          (item) =>
            item.instanceId !== instanceId && rectsOverlap(moving.rect, item.rect)
        )
      ) {
        return;
      }
    }

    const candidateSurface = {
      ...currentSurface,
      items: candidateItems
    };
    updateSurface(
      activeSurface,
      candidateSurface
    );
  }

  function onUpdateItem(instanceId: string, patch: Partial<LayoutItem>) {
    updateSurface(
      activeSurface,
      {
        ...currentSurface,
        items: currentSurface.items.map((item) =>
          item.instanceId === instanceId ? { ...item, ...patch } : item
        )
      },
      { record: true }
    );
  }

  function updateTypography(
    instanceId: string,
    slotId: string,
    patch: Partial<TypographyStyle> | null
  ) {
    updateSurface(activeSurface, {
      ...currentSurface,
      items: currentSurface.items.map((item) => {
        if (item.instanceId !== instanceId) return item;
        const nextTypography = { ...item.typography };
        if (patch === null) {
          delete nextTypography[slotId];
        } else {
          const nextStyle = { ...(nextTypography[slotId] ?? {}), ...patch };
          for (const [key, value] of Object.entries(nextStyle)) {
            if (value === undefined || value === "") {
              delete nextStyle[key as keyof TypographyStyle];
            }
          }
          if (Object.keys(nextStyle).length === 0) delete nextTypography[slotId];
          else nextTypography[slotId] = nextStyle;
        }
        return { ...item, typography: nextTypography };
      })
    });
  }

  function addWidget(widgetId: string) {
    const widget = runtimeWidgetMap.get(widgetId);
    const spec = widget?.surfaces[activeSurface];
    if (!widget || !spec) return;
    let rect = findFreeRect(
      currentSurface.items,
      spec.defaultW,
      spec.defaultH,
      currentSurface.canvas
    );
    if (!rect && currentSurface.canvas.allowOverlap) {
      rect = {
        x: 0,
        y: 0,
        w: spec.defaultW,
        h: spec.defaultH
      };
    }
    if (!rect) {
      setNotice("画布空间不足，请先调整画布大小或移动现有组件。");
      return;
    }
    const instanceId = crypto.randomUUID();
    const zIndex = Math.max(0, ...currentSurface.items.map((item) => item.zIndex)) + 1;
    updateSurface(
      activeSurface,
      {
        ...currentSurface,
        items: [
          ...currentSurface.items,
          {
            instanceId,
            widgetId,
            rect,
            visible: true,
            locked: false,
            zIndex,
            props: {},
            typography: {}
          }
        ]
      },
      { record: true }
    );
    selectItem(instanceId);
  }

  function placeForgeWidget(widgetId: string, inSide = false): boolean {
    const widget = runtimeWidgetMap.get(widgetId);
    const spec = widget?.surfaces.expanded;
    if (!widget || !spec) {
      setNotice("找不到这个插件组件，请重新安装后再试。");
      return false;
    }

    const surface = getSurface(layout!, "expanded");
    let canvas = { ...surface.canvas };
    let rect = findFreeRect(
      surface.items,
      spec.defaultW,
      spec.defaultH,
      canvas
    );

    if (!rect) {
      const requiredHeight =
        contentHeight(surface.items) + 16 + spec.defaultH;
      const expandedHeight = Math.min(900, Math.max(canvas.height, requiredHeight));
      if (expandedHeight > canvas.height) {
        canvas = { ...canvas, height: expandedHeight };
        rect = findFreeRect(surface.items, spec.defaultW, spec.defaultH, canvas);
      }
    }

    if (!rect) {
      setNotice("展开态画布已没有足够位置，请先移动或删除现有组件。");
      return false;
    }

    const instanceId = crypto.randomUUID();
    const zIndex = Math.max(0, ...surface.items.map((item) => item.zIndex)) + 1;
    updateSurface(
      "expanded",
      {
        canvas,
        items: [
          ...surface.items,
          {
            instanceId,
            widgetId,
            rect,
            visible: true,
            locked: false,
            zIndex,
            props: {},
            typography: {}
          }
        ]
      },
      { record: true }
    );
    setEditMode(true);
    setActiveSurface("expanded");
    if (inSide) openSide("layout");
    else setActiveView("layout");
    selectItem(instanceId);
    setNotice("插件已加入展开态，可直接拖动或调整大小。");
    return true;
  }

  function duplicateItem(instanceId: string) {
    const source = currentSurface.items.find((item) => item.instanceId === instanceId);
    if (!source) return;
    const nextId = crypto.randomUUID();
    let rect = findFreeRect(
      currentSurface.items,
      source.rect.w,
      source.rect.h,
      currentSurface.canvas
    );
    if (!rect && currentSurface.canvas.allowOverlap) {
      rect = { ...source.rect };
    }
    if (!rect) {
      setNotice("画布空间不足，请先调整画布大小或移动现有组件。");
      return;
    }
    const zIndex = Math.max(0, ...currentSurface.items.map((item) => item.zIndex)) + 1;
    updateSurface(
      activeSurface,
      {
        ...currentSurface,
        items: [
          ...currentSurface.items,
          {
            ...source,
            instanceId: nextId,
            rect,
            zIndex,
            locked: false,
            props: structuredClone(source.props)
          }
        ]
      },
      { record: true }
    );
    selectItem(nextId);
  }

  function removeItem(instanceId: string) {
    updateSurface(
      activeSurface,
      {
        ...currentSurface,
        items: currentSurface.items.filter((item) => item.instanceId !== instanceId)
      },
      { record: true }
    );
    if (selectedItemId === instanceId) selectItem(null);
  }

  function changeSurface(surface: SurfaceId) {
    setActiveSurface(surface);
    if (!editMode) setPreviewOpen(surface === "expanded");
    const next = getSurface(layout!, surface);
    if (!next.items.some((item) => item.instanceId === selectedItemId)) {
      selectItem(null);
    }
  }

  function openLayoutEditor() {
    setSettingsPage(null);
    setActiveSurface("compact");
    setPreviewOpen(false);
    selectItem(null);
    setEditMode(true);
    setActiveView("layout");
  }

  async function showCurrentLayout(){
    try{await flush();if(window.nexus)await window.nexus.studio.applyLayout(editorTarget);}catch{setNotice("布局未能应用，请重试。");}
  }

  function resetLayout() {
    reset();
    selectItem(null);
  }

  async function exportLayout() {
    if (!window.nexus?.layout.exportToFile) return;
    try {
      const saved = await window.nexus.layout.exportToFile(layout,editorTarget);
      if (saved) setNotice("布局已导出。");
    } catch {
      setNotice("布局导出失败。");
    }
  }

  async function importLayout() {
    if (!window.nexus?.layout.importFromFile) return;
    try {
      const value = await window.nexus.layout.importFromFile(editorTarget);
      if (value === null) return;
      const next = constrainLayoutToWidgets(
        validateTargetLayout(migrateLayoutDocument(value),editorTarget),
        runtimeWidgetMap
      );
      updateLayout(next, { record: true });
      setSelectedItemId(null);
      setSelectedTypographySlotId(null);
      setNotice("布局已导入，可使用撤销恢复。");
    } catch {
      setNotice("无法导入：文件不是有效的 NEXUS 布局。");
    }
  }

  function renderLayoutToolbar() {
    return <header className="workspace-toolbar">
          <span className={`save-state save-state--${saveState}`}>
            {saveState === "saved" && <Check size={11} />}
            {{ saved: "已保存", saving: "保存中", error: "保存失败", loading: "读取中" }[saveState]}
          </span>
          {window.nexus?.studio && <button type="button" className="desktop-mode-button" onClick={() => void showCurrentLayout()}>
            <PanelTopOpen size={13} />应用到桌面
          </button>}
        </header>;
  }

  function renderLayoutEditor(surfaceLayout: NonNullable<typeof activeLayout>) {
    return (
      <div className={`workspace ${editMode ? "" : "workspace--preview"}`}>
        <main className="preview-column">
          <div className="preview-toolbar">
            <div className="segmented" role="tablist" aria-label="编辑的画布">
              <button
                type="button"
                role="tab"
                aria-selected={activeSurface === "compact"}
                className={activeSurface === "compact" ? "is-active" : ""}
                onClick={() => changeSurface("compact")}
              >
                收起态
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeSurface === "expanded"}
                className={activeSurface === "expanded" ? "is-active" : ""}
                onClick={() => changeSurface("expanded")}
              >
                展开态
              </button>
            </div>

            <button
              type="button"
              className={`mode-button ${editMode ? "is-on" : ""}`}
              aria-pressed={editMode}
              onClick={() => {
                setEditMode((value) => !value);
                setPreviewOpen(false);
                selectItem(null);
              }}
            >
              <PencilRuler size={14} />
              {editMode ? "正在编辑" : "预览模式"}
              <ChevronDown size={12} />
            </button>

            {editMode ? (
              <button
                type="button"
                className={`toolbar-toggle ${showGrid ? "is-on" : ""}`}
                aria-pressed={showGrid}
                onClick={() => setShowGrid((value) => !value)}
              >
                <LayoutGrid size={14} />
                网格
              </button>
            ) : null}

            <div className="toolbar-spacer" />

            {window.nexus?.layout ? (
              <>
                <button
                  type="button"
                  className="toolbar-text-button"
                  onClick={() => void importLayout()}
                >
                  <Upload size={13} />
                  导入
                </button>
                <button
                  type="button"
                  className="toolbar-text-button"
                  onClick={() => void exportLayout()}
                >
                  <Download size={13} />
                  导出
                </button>
              </>
            ) : null}

            <button
              type="button"
              className="icon-button toolbar-icon"
              aria-label="撤销"
              disabled={!historyState.canUndo}
              onClick={undo}
            >
              <Undo2 size={15} />
            </button>
            <button
              type="button"
              className="icon-button toolbar-icon"
              aria-label="重做"
              disabled={!historyState.canRedo}
              onClick={redo}
            >
              <Redo2 size={15} />
            </button>
            <button type="button" className="toolbar-text-button" onClick={resetLayout}>
              <RotateCcw size={13} />
              恢复默认
            </button>
          </div>

          <div
            className={`desktop-stage ${editMode ? "is-editing" : ""}`}
            onClick={(event) => {
              if (
                !editMode &&
                previewOpen &&
                !(event.target as HTMLElement).closest(".island-surface")
              ) {
                setPreviewOpen(false);
              }
            }}
          >
            <div className="stage-orbit stage-orbit--one" aria-hidden="true" />
            <div className="stage-orbit stage-orbit--two" aria-hidden="true" />
            <div className="island-anchor">
              <div className="layout-preview-zoom" style={{position:"relative",width:surfaceLayout.canvas.width*previewScale,height:surfaceLayout.canvas.height*previewScale,margin:"auto"}}><div style={{transform:`scale(${previewScale})`,transformOrigin:"top left",width:surfaceLayout.canvas.width,height:surfaceLayout.canvas.height}}>
              <IslandSurface
                key={`${editorTarget}:${visibleSurface}`}
                surface={visibleSurface}
                layout={surfaceLayout}
                editMode={editMode}
                showGrid={showGrid}
                selectedItemId={selectedItemId}
                onSelectItem={selectItem}
                onSelectTypography={(instanceId, slotId) => {
                  setSelectedItemId(instanceId);
                  setSelectedTypographySlotId(slotId);
                }}
                onChangeRect={onChangeRect}
                onBeginTransaction={beginTransaction}
                onCompactActivate={() => setPreviewOpen(true)}
                widgetMap={runtimeWidgetMap}
                interactionScale={previewScale}
              />
              </div></div>
            </div>

            {editMode ? (
              <div className="canvas-badge">
                <span />
                {activeSurface === "compact" ? "收起态" : "展开态"}
                <strong>
                  {currentSurface.canvas.width} × {currentSurface.canvas.height} px
                </strong>
              </div>
            ) : (
              <div className="preview-hint">
                <PanelTopOpen size={14} />
                {previewOpen ? "点击面板外收起" : "点击预览展开"}
              </div>
            )}
          </div>
        </main>

        {editMode ? (
          <StudioPanel
            target={editorTarget}
            surface={activeSurface}
            canvas={currentSurface.canvas}
            items={currentSurface.items}
            selectedItemId={selectedItemId}
            availableWidgets={availableWidgets}
            plugins={runtimePlugins.map((plugin) => plugin.manifest)}
            widgetMap={runtimeWidgetMap}
            selectedTypographySlotId={selectedTypographySlotId}
            onSelectItem={selectItem}
            onSelectTypographySlot={setSelectedTypographySlotId}
            onCanvasChange={onCanvasChange}
            onBeginTransaction={beginTransaction}
            onApplyCompactPreset={() => { updateSurface("compact", createDefaultLayout().compact, {record:true}); selectItem(null); }}
            onUpdateItem={onUpdateItem}
            onUpdateRect={onChangeRect}
            onAddWidget={addWidget}
            onRemoveItem={removeItem}
            onDuplicateItem={duplicateItem}
            onUpdateTypography={updateTypography}
          />
        ) : null}
      </div>
    );
  }

  const workspaceAvailable = !settingsPage && !profileOpen && !syncOpen && !shortcutSetup && !executionSetup;
  return (
    <div className="nexus-app" data-assistant-travelling={flight?.origin}>
      <header className="workspace-brand-header"><img src={wordmark} alt="NEXUS" width={117} height={51} /></header>
      <div className="workspace-body">
      <WorkspaceSidebar active={activeView} sideOpen={!!sidePage}
        onToggleSide={() => sidePage ? setSidePage(null) : setSidePage(lastSidePage.current)}
        onNavigate={navigate} onSettings={() => setSettingsPage("general")} />
      <div className="workspace-content">
        {activeView === "layout" && renderLayoutToolbar()}
      <WorkspaceTransition view={activeView}>
      {(activeView === "ai" || assistantVisited) && (
        <div className="plugin-host workspace-assistant" hidden={activeView !== "ai"}>
          <Suspense fallback={<div role="status" className="workspace-loading">正在打开…</div>}>
            <AiView
              selected={activeView === "ai"}
              active={activeView === "ai" && workspaceAvailable}
              voiceShortcut={voiceShortcut}
              voiceRequest={voiceRequest}
              onNavigate={navigate}
              onOpenNote={openKnowledgeNote}
              onQuote={openSideQuote}
              onResult={result => showAssistantWork(result, "main")}
            />
          </Suspense>
        </div>
      )}
      <Suspense fallback={<div role="status" className="workspace-loading">正在打开…</div>}>
      {activeView === "ai" ? null : activeView === "layout" ? renderLayoutEditor(activeLayout) : activeView === "notes" ? (
        <div className="plugin-host"><NotesView initialNoteId={noteToOpen} /></div>
      ) : activeView === "schedule" ? (
        <div className="plugin-host"><ScheduleView /></div>
      ) : activeView === "knowledge" ? (
        <div className="plugin-host"><KnowledgeView onOpenNote={openKnowledgeNote} /></div>
      ) : activeView === "focus" ? (
        <div className="plugin-host"><FocusView onPlaceWidget={placeForgeWidget} /></div>
      ) : null}
      </Suspense>
      </WorkspaceTransition>
      </div>
      <RightWorkspace page={sidePage} hasQuote={!!sideQuote} onNavigate={openSide} onClose={() => setSidePage(null)}>
        <Suspense fallback={<div role="status" className="workspace-loading">正在打开…</div>}>
          {sideChatVisited && <div className="right-workspace-page" hidden={sidePage !== "ai"}>
            <AiView instance="side" selected={false} active={sidePage === "ai" && workspaceAvailable}
              voiceShortcut={null} voiceRequest={0} onNavigate={navigateSide}
              onOpenNote={id => openKnowledgeNote(id, true)} onQuote={openSideQuote}
              onResult={result => showAssistantWork(result, "side")} />
          </div>}
          {sideNotesVisited && <div className="right-workspace-page" hidden={sidePage !== "notes"}>
            <NotesView initialNoteId={sidePage === "notes" ? sideItem : undefined} preserveDraft />
          </div>}
          {sideQuote && <div className="right-workspace-page" hidden={sidePage !== "quote"}>
            <FollowUpPanel active={sidePage === "quote"} key={sideQuote} quote={sideQuote} onClose={() => setSidePage(null)} />
          </div>}
          {sidePage === "schedule" && <ScheduleView compact revealEventId={sideItem} />}
          {sidePage === "knowledge" && <KnowledgeView onOpenNote={id => openKnowledgeNote(id, true)} />}
          {sidePage === "focus" && <FocusView onPlaceWidget={id => placeForgeWidget(id, true)} />}
          {sidePage === "layout" && <div className="right-layout-editor">{renderLayoutToolbar()}{renderLayoutEditor(activeLayout)}</div>}
        </Suspense>
      </RightWorkspace>
      </div>
      {flight && <AssistantWorkFlight journey={flight.journey} origin={flight.origin} onDone={endFlight} />}
      {notice && !settingsPage ? <div className="app-toast" role="status">{notice}</div> : null}
      <Suspense fallback={null}>
      {understandingToOpen ? <UnderstandingDialog key={understandingToOpen} id={understandingToOpen} onClose={()=>setUnderstandingToOpen(null)} /> : null}
      {recordToOpen ? <KnowledgeRecordDialog key={recordToOpen} id={recordToOpen} onClose={()=>setRecordToOpen(null)} /> : null}
      {settingsPage && <SettingsPanel
        page={settingsPage}
        voiceShortcut={voiceShortcut}
        onSaveVoiceShortcut={saveVoiceShortcut}
        onOpenVoiceGuide={() => { setSettingsPage(null); setVoiceGuide(true); }}
        executionMode={executionMode}
        onSaveExecutionMode={saveExecutionMode}
        notice={settingsPage === "plugins" ? notice : null}
        onPageChange={setSettingsPage}
        onClose={() => setSettingsPage(null)}
        onEditLayout={openLayoutEditor}
        onOpenSync={() => { setSettingsPage(null); setSyncOpen(true); }}
        onOpenProfile={() => { setSettingsPage(null); setProfileOpen(true); }}
        onPlaceWidget={widgetId => {
          const placed = placeForgeWidget(widgetId);
          if (placed) setSettingsPage(null);
          return placed;
        }}
      />}
      {syncOpen&&<MobileSyncPanel onClose={()=>setSyncOpen(false)}/>}
      {profileOpen ? <ProfileQuestionnaire onClose={closeProfile} onSaved={async result => { await refreshNotes(); setNotice(`已更新 AI 知识库中的 ${result.notes.length} 项自述资料。`); }} /> : null}
      {executionSetup && <AssistantExecutionSetup mode={executionMode} onSave={saveExecutionMode} />}
      {shortcutSetup && voiceShortcut && <VoiceShortcutSetup state={voiceShortcut} onSave={saveVoiceShortcut} onDone={completeVoiceGuide} request={guideRequest} />}
      </Suspense>
    </div>
  );
}
