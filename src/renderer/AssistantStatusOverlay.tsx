import { lazy, Suspense, useEffect, useMemo, useRef, useState, type PointerEvent, type Ref, type RefObject } from "react";
import { Bell } from "lucide-react";
import { assistantPanelSize, assistantTabSize, type OverlayAssistantActivity, type OverlayFrame, type OverlayRect } from "../shared/overlay";
import { FOCUS_PHASE_NAMES, focusTimeLabel, type FocusSession } from "../shared/focus";
import type { ScheduleEvent } from "../shared/domain";
import type { VoiceShortcutState } from "../shared/voice-shortcut";
import { useFocus } from "./lib/FocusContext";
import { useNexusData } from "./lib/NexusDataContext";
import { AssistantRing } from "./plugins/ai/AssistantRing";
import "./plugins/ai/assistant-ring.css";

const time = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const assistantLabels = { working: "正在处理", reply: "已回复", approval: "待确认" };
const holdToDragMs = 280;
const QuickChat = lazy(() => import("./plugins/ai/AiView").then(module => ({ default: module.AiView })));

interface StatusSlot {
  kind: "reminder" | "assistant" | "focus" | "schedule";
  heading: string;
  title: string;
  time?: string;
  detail?: string;
}

function eventStatus(event: ScheduleEvent, kind: "reminder" | "schedule", heading: string): StatusSlot {
  const starts = time.format(new Date(event.startAt));
  return { kind, heading, title: event.title, time: starts, detail: `${starts}–${time.format(new Date(event.endAt))}` };
}

function selectStatus(
  events: ScheduleEvent[],
  now: number,
  activity: OverlayAssistantActivity,
  session: FocusSession | null,
  remaining: number,
): StatusSlot | null {
  const current = events.find(event => Date.parse(event.startAt) <= now);
  const reminder = events.find(event => event.reminder && Date.parse(event.startAt) <= now);
  if (reminder) return eventStatus(reminder, "reminder", "日程提醒");
  if (activity !== "idle") {
    return { kind: "assistant", heading: "助手", title: assistantLabels[activity] };
  }
  if (session) return {
    kind: "focus", heading: FOCUS_PHASE_NAMES[session.phase],
    title: session.title || FOCUS_PHASE_NAMES[session.phase], time: focusTimeLabel(remaining),
  };
  const event = current ?? events[0];
  return event ? eventStatus(event, "schedule", current ? "进行中" : "接下来") : null;
}

interface StatusOverlayProps {
  frame: OverlayFrame;
  activity: OverlayAssistantActivity;
  expanded: boolean;
  barRef: Ref<HTMLDivElement>;
  panelRef: Ref<HTMLElement>;
  pointerHeld: RefObject<boolean>;
  onToggle(): void;
}

interface StatusPress {
  id: number;
  left: number;
  latestX: number;
  grabX: number | null;
  timer: number;
  animation: number;
}

export function AssistantStatusOverlay({ frame, activity, expanded, barRef, panelRef, pointerHeld, onToggle }: StatusOverlayProps) {
  const press = useRef<StatusPress | null>(null);
  const ignoreDoubleClickUntil = useRef(0);
  const [dragging, setDragging] = useState(false);
  const mascot = useRef<HTMLSpanElement>(null);
  const gazeFrame = useRef(0);
  const hoverTimer = useRef(0);
  const reduceMotion = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)"), []);
  const [expression, setExpression] = useState<"idle" | "curious" | "smile">("idle");
  const [chatVisited, setChatVisited] = useState(false);
  const [voiceShortcut, setVoiceShortcut] = useState<VoiceShortcutState | null>(null);

  useEffect(() => {
    if (!expanded) return;
    setChatVisited(true);
    let active = true;
    void window.nexus?.voice.getShortcut().then(value => { if (active) setVoiceShortcut(value); }).catch(() => undefined);
    return () => { active = false; };
  }, [expanded]);

  useEffect(() => () => {
    clearTimeout(hoverTimer.current);
    cancelAnimationFrame(gazeFrame.current);
    if (!press.current) return;
    clearTimeout(press.current.timer);
    cancelAnimationFrame(press.current.animation);
    pointerHeld.current = false;
    press.current = null;
  }, [pointerHeld]);

  function lookAt(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType !== "mouse" || reduceMotion.matches) return;
    const { clientX, clientY } = event;
    cancelAnimationFrame(gazeFrame.current);
    gazeFrame.current = requestAnimationFrame(() => {
      const ring = mascot.current;
      if (!ring) return;
      const { left, top, width, height } = ring.getBoundingClientRect();
      const x = clientX - left - width / 2;
      const y = clientY - top - height / 2;
      const reach = Math.max(15, Math.hypot(x, y));
      ring.style.setProperty("--ring-gaze-x", `${5.5 * x / reach}px`);
      ring.style.setProperty("--ring-gaze-y", `${4.8 * y / reach}px`);
    });
  }

  function greetPointer(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType !== "mouse" || press.current) return;
    lookAt(event);
    clearTimeout(hoverTimer.current);
    setExpression("curious");
    hoverTimer.current = window.setTimeout(() => {
      setExpression("smile");
      hoverTimer.current = window.setTimeout(() => setExpression("curious"), 650);
    }, 480);
  }

  function lookAhead() {
    clearTimeout(hoverTimer.current);
    cancelAnimationFrame(gazeFrame.current);
    mascot.current?.style.removeProperty("--ring-gaze-x");
    mascot.current?.style.removeProperty("--ring-gaze-y");
    setExpression("idle");
  }

  function startPress(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary || press.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerHeld.current = true;
    const gesture: StatusPress = {
      id: event.pointerId,
      left: frame.bounds.x + frame.bar.x,
      latestX: event.screenX,
      grabX: null,
      animation: 0,
      timer: window.setTimeout(() => {
        gesture.grabX = gesture.latestX;
        lookAhead();
        setDragging(true);
      }, holdToDragMs),
    };
    press.current = gesture;
  }

  function movePress(event: PointerEvent<HTMLButtonElement>) {
    const gesture = press.current;
    if (!gesture) { lookAt(event); return; }
    if (gesture.id !== event.pointerId) return;
    gesture.latestX = event.screenX;
    const grabX = gesture.grabX;
    if (grabX === null || gesture.animation) return;
    gesture.animation = requestAnimationFrame(() => {
      gesture.animation = 0;
      window.nexus?.overlay.moveAssistant(gesture.left + gesture.latestX - grabX, false);
    });
  }

  function finishPress(event: PointerEvent<HTMLButtonElement>) {
    const gesture = press.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    press.current = null;
    pointerHeld.current = false;
    clearTimeout(gesture.timer);
    cancelAnimationFrame(gesture.animation);
    if (gesture.grabX === null) return;
    const x = event.type === "pointerup" ? event.screenX : gesture.latestX;
    window.nexus?.overlay.moveAssistant(gesture.left + x - gesture.grabX, true);
    ignoreDoubleClickUntil.current = performance.now() + 350;
    setDragging(false);
  }

  const { schedule } = useNexusData();
  const { snapshot, now: clock, remaining } = useFocus();
  const now = Math.floor(clock / 1000) * 1000;
  const events = useMemo(() => {
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    return schedule.filter(item => !item.tentative && !item.reminder?.waiting &&
      Date.parse(item.endAt) > now && Date.parse(item.startAt) < midnight.getTime())
      .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
  }, [now, schedule]);
  const session = snapshot?.session?.status === "running" ? snapshot.session : null;
  const status = selectStatus(events, now, activity, session, remaining);
  const overlayStatus = status?.kind === "reminder" || status?.kind === "schedule"
    ? { view: "schedule", label: `${status.time} ${status.title}`, title: `${status.heading} · ${status.title} · ${status.detail}` } as const
    : status?.kind === "focus" ? { view: "focus", label: `${status.title} ${status.time}`, title: status.heading } as const
    : undefined;
  const anchored = (rect: OverlayRect, size: { width: number; height: number }, scale: number) => ({
    left: rect.x, top: rect.y, width: size.width, height: size.height, transform: `scale(${scale})`,
  });
  const panel = frame.popup;
  return <>
    <div className="assistant-status-anchor" ref={barRef} style={anchored(frame.bar, assistantTabSize, frame.barScale)}>
      <button type="button" className="assistant-status-tab" aria-label="圆环状态岛"
        data-dragging={dragging || undefined}
        aria-description={[
          status && [status.title, status.time].filter(Boolean).join(" "),
          expanded ? "双击收起" : "双击展开", "长按可左右拖动",
        ].filter(Boolean).join("。")} aria-expanded={expanded}
        onPointerEnter={greetPointer} onPointerLeave={lookAhead}
        onPointerDown={startPress} onPointerMove={movePress} onPointerUp={finishPress}
        onPointerCancel={finishPress} onLostPointerCapture={finishPress}
        onDoubleClick={() => { if (performance.now() >= ignoreDoubleClickUntil.current) onToggle(); }}
        onKeyDown={event => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          if (!event.repeat) onToggle();
        }}>
        <span className="assistant-status-mascot" ref={mascot} data-curious={expression === "curious" || undefined}>
          <AssistantRing activity={activity === "working" ? "working" : "idle"} smiling={activity !== "working" && (expanded || expression === "smile")} />
        </span>
        <span className="assistant-status-slot" data-kind={status?.kind}>
          {status && <>
            {status.kind === "reminder" && <Bell size={12} aria-hidden="true" />}
            <span>{status.title}</span>
            {status.time && <time>{status.time}</time>}
          </>}
        </span>
      </button>
    </div>
    {panel && <section ref={panelRef} className="assistant-status-panel" aria-label="桌面助手状态"
      aria-hidden={!expanded} inert={!expanded} data-open={expanded || undefined}
      style={{
        ...anchored(panel, assistantPanelSize, frame.popupScale),
        transformOrigin: `${(frame.bar.x + frame.bar.width / 2 - panel.x) / frame.popupScale}px 0`,
      }}>
      {(expanded || chatVisited) && <Suspense fallback={<span className="assistant-chat-loading" role="status">正在打开…</span>}>
        <QuickChat instance="overlay" active={expanded} selected={false} overlayStatus={overlayStatus}
          voiceShortcut={voiceShortcut} voiceRequest={0}
          onNavigate={view => { if (view !== "settings") void window.nexus?.studio.show(view); }} />
      </Suspense>}
    </section>}
  </>;
}
