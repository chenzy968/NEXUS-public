import { useCallback, useEffect, useRef, useState } from "react";
import {
  cloneLayout,
  migrateLayoutDocument,
  type LayoutDocument,
  type LayoutTarget,
  type SurfaceId,
  type SurfaceLayout
} from "../../shared/layout";
import { createDefaultLayout, createDefaultTaskbarLayout } from "../../shared/layout-presets";
import { validateTargetLayout } from "../../shared/taskbar-layout";
import { constrainLayoutToWidgets } from "./constrainLayout";

const STORAGE_KEY = "nexus.layout.v2";
const HISTORY_LIMIT = 60;

export type SaveState = "loading" | "saving" | "saved" | "error";

interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

async function loadLayout(target: LayoutTarget): Promise<LayoutDocument> {
  try {
    const value = window.nexus
      ? await window.nexus.layout.load(target)
      : JSON.parse(localStorage.getItem(target === "island" ? STORAGE_KEY : `${STORAGE_KEY}.taskbar`) ?? "null");
    return value === null
      ? target === "taskbar" ? createDefaultTaskbarLayout() : createDefaultLayout()
      : constrainLayoutToWidgets(validateTargetLayout(migrateLayoutDocument(value),target));
  } catch (error) {
    console.warn("Unable to load layout", error);
    return target === "taskbar" ? createDefaultTaskbarLayout() : createDefaultLayout();
  }
}

async function saveLayout(layout: LayoutDocument, target: LayoutTarget): Promise<void> {
  if (window.nexus) {
    await window.nexus.layout.save(layout,target);
    return;
  }
  localStorage.setItem(target === "island" ? STORAGE_KEY : `${STORAGE_KEY}.taskbar`, JSON.stringify(layout));
}

export function useLayoutStore(target: LayoutTarget = "island") {
  const [layout, setLayoutState] = useState<LayoutDocument | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("loading");
  const [historyState, setHistoryState] = useState<HistoryState>({
    canUndo: false,
    canRedo: false
  });
  const layoutRef = useRef<LayoutDocument | null>(null);
  const pastRef = useRef<LayoutDocument[]>([]);
  const futureRef = useRef<LayoutDocument[]>([]);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const flush = useCallback(async () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    const current = layoutRef.current;
    if (!current) return;
    setSaveState("saving");
    const job = saveQueue.current.catch(()=>undefined).then(()=>saveLayout(current,target));
    saveQueue.current=job;
    try {await job;setSaveState("saved");}catch(error){setSaveState("error");throw error;}
  },[target]);

  function refreshHistoryState() {
    setHistoryState({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0
    });
  }

  function setLayout(next: LayoutDocument) {
    layoutRef.current = next;
    setLayoutState(next);
  }

  function recordSnapshot(snapshot: LayoutDocument) {
    pastRef.current.push(cloneLayout(snapshot));
    if (pastRef.current.length > HISTORY_LIMIT) pastRef.current.shift();
    futureRef.current = [];
    refreshHistoryState();
  }

  useEffect(() => {
    let cancelled = false;
    void loadLayout(target).then((initial) => {
      if (cancelled) return;
      setLayout(initial);
      setSaveState("saved");
    });
    return () => {
      cancelled = true;
    };
  }, [target]);

  useEffect(() => {
    if (!layout) return;
    setSaveState("saving");
    saveTimerRef.current = setTimeout(() => void flush().catch(error=>console.warn("Unable to save layout",error)),260);
    return () => {if(saveTimerRef.current)clearTimeout(saveTimerRef.current);};
  }, [layout,flush]);

  useEffect(()=>window.nexus?.studio.onHiding(()=>void flush().catch(error=>console.warn("Unable to save hidden editor",error))),[flush]);

  const updateLayout = useCallback(
    (
      recipe: LayoutDocument | ((current: LayoutDocument) => LayoutDocument),
      options: { record?: boolean } = {}
    ) => {
      const current = layoutRef.current;
      if (!current) return;
      const next = typeof recipe === "function" ? recipe(current) : recipe;
      if (JSON.stringify(next) === JSON.stringify(current)) return;
      if (options.record) recordSnapshot(current);
      setLayout(next);
    },
    []
  );

  const beginTransaction = useCallback(() => {
    const current = layoutRef.current;
    if (!current) return;
    recordSnapshot(current);
  }, []);

  const updateSurface = useCallback(
    (surface: SurfaceId, next: SurfaceLayout, options: { record?: boolean } = {}) => {
      updateLayout(
        (current) => ({
          ...current,
          [surface]: next
        }),
        options
      );
    },
    [updateLayout]
  );

  const undo = useCallback(() => {
    const previous = pastRef.current.pop();
    if (!previous) return;
    const current = layoutRef.current;
    if (current) futureRef.current.push(cloneLayout(current));
    setLayout(previous);
    refreshHistoryState();
  }, []);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    const current = layoutRef.current;
    if (current) pastRef.current.push(cloneLayout(current));
    setLayout(next);
    refreshHistoryState();
  }, []);

  const reset = useCallback(() => {
    const current = layoutRef.current;
    if (!current) return;
    recordSnapshot(current);
    setLayout(target === "taskbar" ? createDefaultTaskbarLayout() : createDefaultLayout());
  }, [target]);

  return {
    layout,
    saveState,
    flush,
    historyState,
    updateLayout,
    updateSurface,
    beginTransaction,
    undo,
    redo,
    reset
  };
}
