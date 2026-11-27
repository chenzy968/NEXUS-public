import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";

type Phase = "idle" | "starting" | "listening" | "processing";
interface DictationBridge {
  start(): Promise<{text: string}>;
  stop(): Promise<void>;
  cancel(): Promise<void>;
  addListener(event: "state", listener: (event: {phase: Exclude<Phase, "idle">}) => void): Promise<PluginListenerHandle>;
}
const native = registerPlugin<DictationBridge>("NexusDictation");

export function useDictation(active: boolean, onText: (text: string) => void, onError: (message: string) => void) {
  const available = Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("NexusDictation");
  const [phase, setPhase] = useState<Phase>("idle");
  const session = useRef<object | null>(null);
  const callbacks = useRef({onText, onError});
  callbacks.current = {onText, onError};

  const cancel = useCallback(() => {
    if (!session.current) return;
    session.current = null;
    setPhase("idle");
    void native.cancel().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!available) return;
    const listener = native.addListener("state", ({phase}) => { if (session.current) setPhase(phase); });
    void listener.catch(() => undefined);
    return () => {
      void listener.then(handle => handle.remove()).catch(() => undefined);
      cancel();
    };
  }, [available, cancel]);
  useEffect(() => { if (!active) cancel(); }, [active, cancel]);

  function start() {
    if (!available || !active || session.current) return;
    const request = {};
    session.current = request;
    setPhase("starting");
    void native.start().then(({text}) => {
      if (session.current === request && text.trim()) callbacks.current.onText(text.trim());
    }).catch(error => {
      if (session.current === request && error?.code !== "CANCELLED") {
        callbacks.current.onError(error instanceof Error ? error.message : "系统听写暂时不可用。");
      }
    }).finally(() => {
      if (session.current !== request) return;
      session.current = null;
      setPhase("idle");
    });
  }

  function stop() {
    if (!session.current || phase !== "listening") return;
    setPhase("processing");
    void native.stop().catch(() => cancel());
  }

  return {available, phase, start, stop, cancel};
}

export function useHoldForDictation(enabled: boolean, onHold: () => void) {
  const press = useRef<{id:number; x:number; y:number; timer:number} | null>(null);
  const consumed = useRef(0);
  const clear = useCallback(() => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  }, []);
  useEffect(() => { if (!enabled) clear(); return clear; }, [clear, enabled]);

  return {
    onPointerDown(event: PointerEvent<HTMLTextAreaElement>) {
      if (!enabled || !event.isPrimary || event.button !== 0) return;
      clear();
      const input = event.currentTarget;
      const timer = window.setTimeout(() => {
        press.current = null;
        consumed.current = performance.now() + 1300;
        input.blur();
        onHold();
      }, 430);
      press.current = {id:event.pointerId, x:event.clientX, y:event.clientY, timer};
    },
    onPointerMove(event: PointerEvent<HTMLTextAreaElement>) {
      const current = press.current;
      if (current?.id === event.pointerId && Math.hypot(current.x - event.clientX, current.y - event.clientY) > 12) clear();
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onPointerLeave: clear,
    onContextMenu(event: React.MouseEvent<HTMLTextAreaElement>) {
      if (performance.now() < consumed.current) event.preventDefault();
    },
    onClick(event: React.MouseEvent<HTMLTextAreaElement>) {
      if (performance.now() >= consumed.current) return;
      event.preventDefault();
      event.currentTarget.blur();
    },
  };
}
