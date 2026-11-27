import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { AssistantRing, type AssistantActivity } from "./AssistantRing";

interface Point { x: number; y: number }
export type MoveMascot = (target: (Point & { pointAt?: Point }) | null) => void;
interface Grab {
  id: number;
  start: Point;
  last: Point;
  offset: Point;
  sampledAt: number;
  held: boolean;
}

const positionKey = "nexus.assistant-ring-position.v1";
const origin: Point = { x: 0, y: 0 };
const holdDelay = 220;
const clickSlop = 7;
const gazeRadius = 100;
// Velocities are in pixels per millisecond so the glide is independent of refresh rate.
const friction = 0.009;
const maxSpeed = 2;
const minimumSpeed = 0.035;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function readPosition(): Point {
  try {
    const value = JSON.parse(localStorage.getItem(positionKey) ?? "null");
    if (Number.isFinite(value?.x) && Number.isFinite(value?.y)) {
      return { x: clamp(value.x, 0, 1), y: clamp(value.y, 0, 1) };
    }
  } catch { /* Use the upper-left corner when no position can be read. */ }
  return origin;
}

export function AssistantMascot({ activity, active, moveRef, hasQuote, onClick, onPickUp, idleLabel = "开始输入" }: {
  activity: AssistantActivity;
  active: boolean;
  moveRef: RefObject<MoveMascot | null>;
  hasQuote: boolean;
  onClick(): void;
  onPickUp?(): void;
  idleLabel?: string;
}) {
  const area = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [smiling, setSmiling] = useState(false);
  const smileTimer = useRef(0);
  const pickUp = useRef(onPickUp);
  useLayoutEffect(() => { pickUp.current = onPickUp; }, [onPickUp]);

  useLayoutEffect(() => {
    if (!active) setSmiling(false);
    return () => window.clearTimeout(smileTimer.current);
  }, [active]);

  function smileAndFocus() {
    window.clearTimeout(smileTimer.current);
    setSmiling(true);
    smileTimer.current = window.setTimeout(() => setSmiling(false), 880);
    onClick();
  }

  useLayoutEffect(() => {
    if (!active || !area.current || !shell.current || !trigger.current) return;
    const boundary = area.current;
    const element = shell.current;
    const button = trigger.current;
    const page = boundary.parentElement;

    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let saved = readPosition();
    let limits = origin;
    let position = origin;
    let velocity = origin;
    let grab: Grab | null = null;
    let frame = 0;
    let holdTimer = 0;
    let lastFrame = 0;
    let suppressClick = false;
    let gliding = false;
    let gazeFrame = 0;
    let gazeBounds: DOMRect | null = null;
    let gazeTarget = origin;
    let currentGaze = origin;
    let following = false;
    let facing = 0;

    function paintGaze() {
      gazeFrame = 0;
      currentGaze = gazeTarget;
      element.style.setProperty("--ring-gaze-x", `${gazeTarget.x}px`);
      element.style.setProperty("--ring-gaze-y", `${gazeTarget.y}px`);
    }

    function resetGaze() {
      cancelAnimationFrame(gazeFrame);
      gazeTarget = origin;
      gazeBounds = null;
      paintGaze();
    }

    function trackGaze(event: PointerEvent) {
      if ((event.pointerType !== "mouse" && !(pickUp.current && event.pointerType === "touch" && event.type === "pointerdown")) ||
        grab || gliding || reduceMotion.matches) return;
      const bounds = gazeBounds ??= element.getBoundingClientRect();
      const x = event.clientX - bounds.left - bounds.width / 2;
      const y = event.clientY - bounds.top - bounds.height / 2;
      const distance = Math.hypot(x, y);
      const strength = clamp((gazeRadius - distance) / 32, 0, 1) / Math.max(22, distance);
      gazeTarget = { x: x * strength * 4.2, y: y * strength * 3.5 };
      if (!gazeFrame && Math.hypot(gazeTarget.x - currentGaze.x, gazeTarget.y - currentGaze.y) > .04) {
        gazeFrame = requestAnimationFrame(paintGaze);
      }
    }

    function paint() {
      gazeBounds = null;
      element.style.transform = `translate3d(${position.x}px, ${position.y}px, 0)`;
      element.style.setProperty("--ring-bank", `${clamp(velocity.x * 13, -23, 23)}deg`);
    }

    const moveTo: MoveMascot = target => {
      if (grab || gliding || (!target && !following)) return;
      const bounds = boundary.getBoundingClientRect();
      const centerX = element.offsetWidth / 2;
      const centerY = element.offsetHeight / 2;
      const next = target ? {
        x: clamp(target.x - bounds.left - centerX, 0, limits.x),
        y: clamp(target.y - bounds.top - centerY, 0, limits.y),
      } : origin;
      const aim = target?.pointAt;
      const angle = aim ? 47 + Math.atan2(aim.y - bounds.top - next.y - centerY, aim.x - bounds.left - next.x - centerX) * 180 / Math.PI : 0;
      facing += ((angle - facing + 540) % 360) - 180;
      following = Boolean(target);
      element.toggleAttribute("data-aiming", Boolean(aim));
      element.style.setProperty("--ring-aim", `${facing}deg`);
      if (next.x === position.x && next.y === position.y) return;
      element.dataset.flight = "flying";
      position = next;
      paint();
    };

    function save() {
      saved = {
        x: limits.x ? position.x / limits.x : saved.x,
        y: limits.y ? position.y / limits.y : saved.y,
      };
      try { localStorage.setItem(positionKey, JSON.stringify(saved)); }
      catch { /* The position still applies in this view when storage is unavailable. */ }
    }

    function stop() {
      const pointer = grab;
      grab = null;
      window.clearTimeout(holdTimer);
      cancelAnimationFrame(frame);
      frame = 0;
      if (pointer?.held || gliding) save();
      if (pointer && button.hasPointerCapture(pointer.id)) button.releasePointerCapture(pointer.id);
      gliding = false;
      velocity = origin;
      delete element.dataset.motion;
      paint();
    }

    function measure() {
      gazeBounds = null;
      const width = boundary.clientWidth;
      const height = boundary.clientHeight;
      if (!width || !height) return;
      const next = { x: Math.max(0, width - element.offsetWidth), y: Math.max(0, height - element.offsetHeight) };
      if (next.x === limits.x && next.y === limits.y) return;
      stop();
      limits = next;
      position = { x: saved.x * limits.x, y: saved.y * limits.y };
      paint();
    }

    function begin(event: PointerEvent) {
      if (event.button !== 0 || !event.isPrimary || grab) return;
      if (gliding) stop();
      suppressClick = false;
      const point = { x: event.clientX, y: event.clientY };
      const pending: Grab = { id: event.pointerId, start: point, last: point, offset: origin, sampledAt: 0, held: false };
      grab = pending;
      button.setPointerCapture(event.pointerId);
      holdTimer = window.setTimeout(() => {
        if (grab !== pending) return;
        if (element.dataset.flight) {
          const rendered = new DOMMatrixReadOnly(getComputedStyle(element).transform);
          delete element.dataset.flight;
          position = { x: rendered.e, y: rendered.f };
          paint();
        }
        pending.held = true;
        pending.offset = { x: pending.last.x - position.x, y: pending.last.y - position.y };
        pending.sampledAt = performance.now();
        suppressClick = true;
        resetGaze();
        delete element.dataset.aiming;
        element.style.removeProperty("--ring-aim");
        facing = 0;
        element.dataset.motion = "held";
        pickUp.current?.();
      }, holdDelay);
    }

    function move(event: PointerEvent) {
      if (!grab || grab.id !== event.pointerId) return;
      const point = { x: event.clientX, y: event.clientY };
      grab.last = point;
      if (!grab.held) {
        if (Math.hypot(point.x - grab.start.x, point.y - grab.start.y) > clickSlop) {
          window.clearTimeout(holdTimer);
          suppressClick = true;
        }
        return;
      }
      const next = {
        x: clamp(point.x - grab.offset.x, 0, limits.x),
        y: clamp(point.y - grab.offset.y, 0, limits.y),
      };
      const now = performance.now();
      const elapsed = Math.max(1, now - grab.sampledAt);
      const weight = 1 - Math.exp(-elapsed / 28);
      const dx = (next.x - position.x) / elapsed;
      const dy = (next.y - position.y) / elapsed;
      velocity = {
        x: velocity.x + (dx - velocity.x) * weight,
        y: velocity.y + (dy - velocity.y) * weight,
      };
      position = next;
      grab.sampledAt = now;
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; paint(); });
    }

    function glide(now: number) {
      const elapsed = clamp(now - lastFrame, 0, 40);
      lastFrame = now;
      const decay = Math.exp(-friction * elapsed);
      const travel = (1 - decay) / friction;
      const x = position.x + velocity.x * travel;
      const y = position.y + velocity.y * travel;
      position = { x: clamp(x, 0, limits.x), y: clamp(y, 0, limits.y) };
      velocity = {
        x: velocity.x * decay * (x === position.x ? 1 : -0.24),
        y: velocity.y * decay * (y === position.y ? 1 : -0.24),
      };
      if (Math.hypot(velocity.x, velocity.y) < minimumSpeed) stop();
      else {
        paint();
        frame = requestAnimationFrame(glide);
      }
    }

    function release(event: PointerEvent) {
      if (!grab || grab.id !== event.pointerId) return;
      if (!grab.held || reduceMotion.matches) { stop(); return; }
      const speed = Math.hypot(velocity.x, velocity.y);
      const age = Math.max(0, performance.now() - grab.sampledAt - 40);
      const dampening = Math.exp(-age / 32);
      if (speed * dampening < minimumSpeed) { stop(); return; }
      grab = null;
      if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);
      cancelAnimationFrame(frame);
      const factor = Math.min(1, maxSpeed / speed) * dampening;
      velocity = { x: velocity.x * factor, y: velocity.y * factor };
      gliding = true;
      element.dataset.motion = "gliding";
      paint();
      lastFrame = performance.now();
      frame = requestAnimationFrame(glide);
    }

    function cancel(event: PointerEvent) { if (event.pointerId === grab?.id) stop(); }
    function suppressDragClick(event: MouseEvent) {
      if (!suppressClick || !event.detail) return;
      event.preventDefault();
      event.stopPropagation();
    }
    function onVisibility() {
      if (!document.hidden) return;
      resetGaze();
      if (grab || gliding) stop();
    }
    function onMotionPreference() {
      if (!reduceMotion.matches) return;
      resetGaze();
      if (gliding) stop();
    }

    measure();
    moveRef.current = moveTo;
    const resize = new ResizeObserver(measure);
    resize.observe(boundary);
    button.addEventListener("pointerdown", begin);
    button.addEventListener("pointermove", move);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", cancel);
    button.addEventListener("lostpointercapture", cancel);
    button.addEventListener("click", suppressDragClick);
    page?.addEventListener("pointermove", trackGaze, { passive: true });
    if (pickUp.current) {
      page?.addEventListener("pointerdown", trackGaze, { capture: true, passive: true });
      page?.addEventListener("pointerup", resetGaze);
      page?.addEventListener("pointercancel", resetGaze);
    }
    page?.addEventListener("pointerleave", resetGaze);
    document.addEventListener("visibilitychange", onVisibility);
    reduceMotion.addEventListener("change", onMotionPreference);
    return () => {
      moveRef.current = null;
      resize.disconnect();
      button.removeEventListener("pointerdown", begin);
      button.removeEventListener("pointermove", move);
      button.removeEventListener("pointerup", release);
      button.removeEventListener("pointercancel", cancel);
      button.removeEventListener("lostpointercapture", cancel);
      button.removeEventListener("click", suppressDragClick);
      page?.removeEventListener("pointermove", trackGaze);
      page?.removeEventListener("pointerleave", resetGaze);
      page?.removeEventListener("pointerdown", trackGaze, true);
      page?.removeEventListener("pointerup", resetGaze);
      page?.removeEventListener("pointercancel", resetGaze);
      document.removeEventListener("visibilitychange", onVisibility);
      reduceMotion.removeEventListener("change", onMotionPreference);
      resetGaze();
      stop();
      delete element.dataset.flight;
      delete element.dataset.aiming;
      element.style.removeProperty("--ring-aim");
    };
  }, [active, moveRef]);

  return (
    <div className="ai-assistant-area" ref={area}>
      <div className="ai-assistant-position" ref={shell}>
        <button
          ref={trigger}
          type="button"
          className="ai-assistant-trigger"
          aria-label={hasQuote ? "侧栏追问" : idleLabel}
          title={hasQuote ? "在侧栏追问选中文字" : "单击开始输入，长按拖动"}
          disabled={!active}
          onMouseDown={event => { if (hasQuote) event.preventDefault(); }}
          onClick={smileAndFocus}
        >
          <span className="ai-assistant-grip"><AssistantRing activity={activity} smiling={smiling} /></span>
        </button>
      </div>
    </div>
  );
}
