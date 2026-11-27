import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { focusRemaining, type FocusCommand, type FocusSettings, type FocusSnapshot } from "../../shared/focus";

interface FocusContextValue {
  snapshot: FocusSnapshot | null; now: number; remaining: number; busy: boolean; error: string;
  command(input: FocusCommand): Promise<void>;
  saveSettings(input: FocusSettings): Promise<void>;
}
const Context = createContext<FocusContextValue | null>(null);
export function FocusProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<FocusSnapshot | null>(null), [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const offset = useRef(0), mounted = useRef(true), lock = useRef(false);
  const accept = useCallback((value: FocusSnapshot) => { if (!mounted.current) return; offset.current = value.now - Date.now(); setSnapshot(value); setNow(value.now); }, []);
  const refresh = useCallback(async () => { if (window.nexus?.focus) accept(await window.nexus.focus.snapshot()); }, [accept]);
  useEffect(() => {
    mounted.current = true;
    void refresh().catch(cause => setError(cause instanceof Error ? cause.message : "无法读取专注状态。"));
    const unsubscribe = window.nexus?.data.onChanged(kind => { if (kind === "focus") { void refresh().catch(() => undefined); } });
    const timer = setInterval(() => void refresh().catch(() => undefined), 15_000);
    return () => { mounted.current = false; unsubscribe?.(); clearInterval(timer); };
  }, [refresh]);
  useEffect(() => {
    if (snapshot?.session?.status !== "running") return;
    const timer = setInterval(() => setNow(Date.now() + offset.current), 250);
    return () => clearInterval(timer);
  }, [snapshot?.session?.status]);
  async function perform(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try { await action(); }
    catch (cause) { const text = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "操作失败，请重试。"; if (mounted.current) setError(text); throw new Error(text); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  const command = (input: FocusCommand) => perform(async () => { accept(await window.nexus!.focus.command(input)); });
  const saveSettings = (input: FocusSettings) => perform(async () => { accept(await window.nexus!.focus.saveSettings(input)); });
  return <Context.Provider value={{ snapshot, now, remaining: snapshot?.session ? focusRemaining(snapshot.session, now) : (snapshot?.settings.focusMinutes ?? 25) * 60_000, busy, error, command, saveSettings }}>{children}</Context.Provider>;
}
export function useFocus() { const context = useContext(Context); if (!context) throw new Error("FocusProvider missing"); return context; }
