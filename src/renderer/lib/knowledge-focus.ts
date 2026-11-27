import { useSyncExternalStore } from "react";

export const DEFAULT_KNOWLEDGE_FOCUS_DAYS = 3;
const KEY = "nexus.knowledge.focus-window-days";
const LEGACY = "nexus.knowledge.time-window-days";
const CHANGE = "nexus:knowledge-focus-window";

export const isKnowledgeFocusDays = (days: number) => Number.isInteger(days) && days >= 1 && days <= 3650;

function read() {
  const saved = Number(localStorage.getItem(KEY));
  if (isKnowledgeFocusDays(saved)) return saved;
  const legacy = Number(localStorage.getItem(LEGACY));
  return isKnowledgeFocusDays(legacy) && legacy !== 30 ? legacy : DEFAULT_KNOWLEDGE_FOCUS_DAYS;
}

function subscribe(notify: () => void) {
  window.addEventListener(CHANGE, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(CHANGE, notify);
    window.removeEventListener("storage", notify);
  };
}

export function useKnowledgeFocusDays() {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_KNOWLEDGE_FOCUS_DAYS);
}

export function setKnowledgeFocusDays(days: number) {
  if (!isKnowledgeFocusDays(days)) return;
  localStorage.setItem(KEY, String(days));
  window.dispatchEvent(new Event(CHANGE));
}
