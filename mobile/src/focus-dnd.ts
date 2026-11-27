import { Capacitor, registerPlugin } from "@capacitor/core";
import { useCallback, useEffect, useRef, useState } from "react";

interface DndState {
  configured: boolean;
  enabled: boolean;
  authorized: boolean;
  active: boolean;
  ruleDisabled: boolean;
}
interface FocusDndBridge {
  setEnabled(options: { enabled: boolean }): Promise<DndState>;
  renew(options: { remainingMs: number }): Promise<DndState>;
  openPermission(): Promise<DndState>;
}
const native = registerPlugin<FocusDndBridge>("NexusFocusDnd");

export function useFocusDnd() {
  const available = Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("NexusFocusDnd");
  const leases = useRef(new Map<string, number>());
  const timer = useRef<number | undefined>(undefined);
  const chain = useRef(Promise.resolve());
  const [state, setState] = useState<DndState | null>(null);
  const [error, setError] = useState("");

  const enqueue = useCallback((operation: () => Promise<DndState>) => {
    const job = chain.current.then(operation).then(value => { setState(value); setError(""); return value; });
    chain.current = job.then(() => undefined, cause => setError(cause instanceof Error ? cause.message : "无法修改手机免打扰。"));
    return job;
  }, []);

  const renew = useCallback(function update() {
    if (!available) return;
    void enqueue(() => {
      clearTimeout(timer.current);
      const now = Date.now();
      let end = now;
      for (const [peer, limit] of leases.current) {
        if (limit <= now) leases.current.delete(peer);
        else end = Math.max(end, limit);
      }
      const remainingMs = end - now;
      if (remainingMs > 0) timer.current = window.setTimeout(update, remainingMs);
      return native.renew({ remainingMs });
    }).catch(() => undefined);
  }, [available, enqueue]);

  const receive = useCallback((peerId: string, remainingMs: number) => {
    if (!available) return;
    if (remainingMs > 0) leases.current.set(peerId, Date.now() + remainingMs);
    else leases.current.delete(peerId);
    renew();
  }, [available, renew]);

  async function setEnabled(enabled: boolean) {
    const value = await enqueue(() => native.setEnabled({ enabled }));
    if (enabled && !value.authorized) await openPermission();
    else renew();
  }
  function openPermission() { return enqueue(() => native.openPermission()).then(() => undefined); }
  useEffect(() => { renew(); return () => clearTimeout(timer.current); }, [renew]);

  return { available, state, error, receive, renew, setEnabled, openPermission };
}

export type FocusDndControls = ReturnType<typeof useFocusDnd>;
