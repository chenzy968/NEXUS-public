import { useEffect, useRef, useState } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { chooseHomeGreeting, ORDINARY_OPENINGS_BETWEEN_CONTEXT } from "../../src/shared/home-greeting";
import type { ScheduleEvent } from "../../src/shared/domain";
import { mobileStore } from "./store";
import { haptic } from "./haptics";

const historyKey = "nexus.home-greeting.v1";

export function useGreeting(active: boolean) {
  const [line, setLine] = useState("");
  const lastPick = useRef(0);
  useEffect(() => {
    if (!active) return;
    const pick = () => {
      const now = Date.now();
      if (document.hidden || now - lastPick.current < 250) return;
      lastPick.current = now;
      let history: Parameters<typeof chooseHomeGreeting>[2] = {
        line: null, ordinaryOpenings: ORDINARY_OPENINGS_BETWEEN_CONTEXT,
      };
      try {
        const saved = JSON.parse(localStorage.getItem(historyKey) ?? "null");
        if (typeof saved?.line === "string" && Number.isInteger(saved.ordinaryOpenings) && saved.ordinaryOpenings >= 0)
          history = saved;
      } catch { /* Use the default rotation. */ }
      const next = chooseHomeGreeting(mobileStore.records<ScheduleEvent>("event"), now, history);
      try { localStorage.setItem(historyKey, JSON.stringify(next)); }
      catch { /* The greeting can still be displayed. */ }
      setLine(next.line);
    };
    pick();
    document.addEventListener("visibilitychange", pick);
    const subscription = Capacitor.isNativePlatform()
      ? App.addListener("resume", pick)
      : undefined;
    return () => {
      document.removeEventListener("visibilitychange", pick);
      if (subscription) void subscription.then((handle) => handle.remove());
    };
  }, [active]);
  return line;
}

export function ReplyText({ message, live, onDone }: {
  message: string; live: boolean; onDone: () => void;
}) {
  const [shown, setShown] = useState(0);
  const text = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!live) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || document.hidden) {
      onDone();
      return;
    }
    const graphemes = Array.from(message);
    const started = performance.now();
    let lastTick = started - 145, ticks = 0, frame = 0, rendered = 0;
    const step = Math.max(3, Math.ceil(graphemes.length / 38));
    const paint = (now: number) => {
      const next = Math.min(graphemes.length, (1 + Math.floor((now - started) / 26)) * step);
      if (next !== rendered) {
        rendered = next;
        setShown(graphemes.slice(0, next).join("").length);
        if (ticks < 6 && now - lastTick >= 145 && text.current) {
          const bounds = text.current.getBoundingClientRect();
          const scroller = text.current.closest(".messages")?.getBoundingClientRect();
          if (scroller && bounds.bottom > scroller.top && bounds.top < scroller.bottom) {
            haptic("output");
            lastTick = now;
            ticks += 1;
          }
        }
      }
      if (next < graphemes.length) frame = requestAnimationFrame(paint);
      else onDone();
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [live, message, onDone]);
  return (
    <p className="reply-text" aria-label={live ? message : undefined} ref={text}>
      {live ? <span aria-hidden="true">{message.slice(0, shown)}<span className="unrevealed">{message.slice(shown)}</span></span> : message}
    </p>
  );
}
