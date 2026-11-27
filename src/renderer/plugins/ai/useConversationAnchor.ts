import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { MoveMascot } from "./AssistantMascot";

const restDelay = 2600;

export function useConversationAnchor(
  listRef: RefObject<HTMLDivElement | null>,
  moveMascot: RefObject<MoveMascot | null>,
  active: boolean,
  busy: boolean,
) {
  const [quote, setQuote] = useState("");
  const stickToEnd = useRef(true);
  const refresh = useRef<(() => void) | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!active || !list) { setQuote(""); return; }
    let frame = 0;
    let idleTimer = 0;
    let selectionTimer = 0;
    let selecting = false;
    let awake = false;

    function update() {
      frame = 0;
      if (!list) return;
      const viewport = list.getBoundingClientRect();
      const selection = window.getSelection();
      const range = selection && !selection.isCollapsed && selection.rangeCount ? selection.getRangeAt(0) : null;
      const inLog = range && list.contains(range.startContainer) && list.contains(range.endContainer);
      const picked = inLog && !selecting ? range.toString().trim().slice(0, 6000) : "";
      const selectedLine = picked && range ? Array.from(range.getClientRects()).find(rect =>
        rect.width > 0 && rect.bottom > viewport.top && rect.top < viewport.bottom) : undefined;
      setQuote(selectedLine ? picked : "");
      const reply = awake || busyRef.current ?
        list.querySelector('[data-mascot-reply="pending"]') ?? list.querySelector('[data-mascot-reply="current"]') : null;
      const rect = selectedLine || reply?.getBoundingClientRect();
      if (rect && rect.height > 0 && rect.bottom > viewport.top && rect.top < viewport.bottom) {
        const left = reply?.getBoundingClientRect().left ?? viewport.left + parseFloat(getComputedStyle(list).paddingLeft);
        const focusY = Math.max(viewport.top, Math.min(viewport.bottom, rect.top + Math.min(rect.height / 2, 16)));
        const y = Math.max(viewport.top + 28, Math.min(viewport.bottom - 28, focusY));
        moveMascot.current?.({ x: left - 33, y, pointAt: selectedLine ? { x: rect.left + Math.min(rect.width / 2, 30), y: focusY } : undefined });
      } else moveMascot.current?.(null);
    }

    function schedule() { if (!frame) frame = requestAnimationFrame(update); }
    function wake() {
      if (busyRef.current) {
        awake = true;
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(() => { awake = false; schedule(); }, restDelay);
      }
      schedule();
    }
    function onScroll() {
      if (!list) return;
      stickToEnd.current = list.scrollHeight - list.scrollTop - list.clientHeight < 64;
      if (awake || busyRef.current || window.getSelection()?.isCollapsed === false) schedule();
    }
    function onSelection() {
      if (selecting) return;
      window.clearTimeout(selectionTimer);
      selectionTimer = window.setTimeout(schedule, 45);
    }
    function onDown(event: PointerEvent) { if (event.button === 0) selecting = true; }
    function onUp() {
      if (!selecting) return;
      selecting = false;
      onSelection();
    }

    refresh.current = wake;
    const observer = new ResizeObserver(schedule);
    observer.observe(list);
    list.addEventListener("scroll", onScroll, { passive: true });
    list.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    document.addEventListener("selectionchange", onSelection);
    return () => {
      refresh.current = null;
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(idleTimer);
      window.clearTimeout(selectionTimer);
      list.removeEventListener("scroll", onScroll);
      list.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.removeEventListener("selectionchange", onSelection);
    };
  }, [active, listRef, moveMascot]);

  return { quote, stickToEnd, refresh };
}
