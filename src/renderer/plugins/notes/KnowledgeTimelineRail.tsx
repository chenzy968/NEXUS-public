import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import { displaySpaceDate, spaceDayMs, type SpacePoint } from "../../../shared/knowledge-space";
import { timelineCameraDepth, timelineDayAtDepth } from "../../../shared/knowledge-space-layout";

interface Projection { x: number; y: number; scale: number }
interface TimelineRailProps {
  project: (point: SpacePoint) => Projection;
  stops: readonly { day: number; depth: number }[];
  today: number;
  day: number | null;
  focused: boolean;
  onRoam: (day: number) => void;
  onFocus: (day: number) => void;
  onReset: () => void;
  onBegin: () => void;
}
interface Drag {
  id: number;
  x: number;
  y: number;
  depthAt: (x: number, y: number) => number;
  moved: boolean;
}

const lowest = Date.parse("0001-01-01T00:00:00Z");
const highest = Date.parse("9999-12-31T00:00:00Z");
const roundDay = (value: number) => Math.round(value / spaceDayMs) * spaceDayMs;
const supportedDay = (value: number) => Math.min(highest, Math.max(lowest, value));
const railHalfLength = 365;

export function KnowledgeTimelineRail({ project, stops, today, day, focused, onRoam, onFocus, onReset, onBegin }: TimelineRailProps) {
  const description = useId();
  const rail = useRef<SVGGElement>(null);
  const gesture = useRef<Drag | null>(null);
  const lastWheel = useRef(-Infinity);
  const [moving, setMoving] = useState(false);
  const [anchor, setAnchor] = useState(0);
  const railPoint = (depth: number) => project({ x: 144, y: 150, z: depth });
  const start = railPoint(-railHalfLength);
  const end = railPoint(railHalfLength);
  const markerWorld = day === null ? null : timelineCameraDepth(stops, day);
  const railCenter = markerWorld !== null && Math.abs(markerWorld - anchor) > railHalfLength + 1e-5 ? markerWorld : anchor;
  const marker = markerWorld === null ? null : railPoint(markerWorld - railCenter);
  const markedDay = roundDay(day ?? today);
  const dateAt = (depth: number) => supportedDay(timelineDayAtDepth(stops, depth));

  const nextAnchor = markerWorld === null ? 0 : railCenter;
  useEffect(() => {
    setAnchor(nextAnchor);
  }, [nextAnchor]);

  useEffect(() => {
    const element = rail.current;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const direction = Math.sign(event.deltaY || event.deltaX);
      const now = performance.now();
      if (!direction || gesture.current || now - lastWheel.current < 120) return;
      lastWheel.current = now;
      const from = markerWorld ?? railCenter;
      const day = supportedDay(timelineDayAtDepth(stops, from + direction * railHalfLength * 1.5));
      const distance = timelineCameraDepth(stops, day) - from;
      setAnchor(railCenter + distance);
      onRoam(day);
    };
    element?.addEventListener("wheel", wheel, { passive: false });
    return () => element?.removeEventListener("wheel", wheel);
  }, [markerWorld, onRoam, railCenter, stops]);

  function place(event: PointerEvent<SVGGElement>) {
    if (!event.isPrimary || event.button !== 0 || gesture.current) return;
    const matrix = event.currentTarget.ownerSVGElement?.getScreenCTM();
    if (!matrix) return;
    event.stopPropagation();
    onBegin();
    const from = new DOMPoint(start.x, start.y).matrixTransform(matrix);
    const to = new DOMPoint(end.x, end.y).matrixTransform(matrix);
    const x = to.x - from.x, y = to.y - from.y;
    const squared = Math.max(1, x * x + y * y);
    const w0 = 1 / start.scale, w1 = 1 / end.scale;
    const fromDepth = railCenter;
    const depthAt = (clientX: number, clientY: number) => {
      const screenPosition = ((clientX - from.x) * x + (clientY - from.y) * y) / squared;
      const bounded = Math.max(0, Math.min(1, screenPosition));
      const fraction = bounded * w0 / (w1 * (1 - bounded) + w0 * bounded);
      return fromDepth + (fraction * 2 - 1) * railHalfLength;
    };
    const pressedDepth = depthAt(event.clientX, event.clientY);
    const pressedMarker = (event.target as Element).closest(".knowledge-timeline-marker");
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, depthAt, moved: false };
    event.currentTarget.focus({ preventScroll: true });
    if (!pressedMarker) onRoam(dateAt(pressedDepth));
  }

  function drag(event: PointerEvent<SVGGElement>) {
    const active = gesture.current;
    if (!active || active.id !== event.pointerId) return;
    event.stopPropagation();
    if (!active.moved && Math.hypot(event.clientX - active.x, event.clientY - active.y) < 3) return;
    if (!active.moved) {
      active.moved = true;
      setMoving(true);
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    onRoam(dateAt(active.depthAt(event.clientX, event.clientY)));
  }

  function finish(event: PointerEvent<SVGGElement>) {
    const active = gesture.current;
    if (active?.id !== event.pointerId) return;
    if (active.moved && event.type === "pointerup") onRoam(dateAt(active.depthAt(event.clientX, event.clientY)));
    gesture.current = null;
    setMoving(false);
  }

  const firstDay = roundDay(dateAt(railCenter - railHalfLength));
  const lastDay = roundDay(dateAt(railCenter + railHalfLength));
  return (
    <g ref={rail} className="knowledge-timeline-rail"
      role="slider" tabIndex={0} aria-label="拖动时间轴" aria-describedby={description}
      aria-valuemin={Math.min(firstDay, markedDay) / spaceDayMs} aria-valuemax={Math.max(lastDay, markedDay) / spaceDayMs}
      aria-valuenow={markedDay / spaceDayMs} aria-valuetext={displaySpaceDate(markedDay)}
      data-moving={moving || undefined} data-focused={focused || undefined}
      onPointerDown={place} onPointerMove={drag} onPointerUp={finish} onPointerCancel={finish}
      onLostPointerCapture={finish} onPointerLeave={event => { if (!gesture.current?.moved) finish(event); }}
      onClick={event => event.stopPropagation()}
      onDoubleClick={event => {
        event.stopPropagation();
        if (day !== null && (event.target as Element).closest(".knowledge-timeline-marker")) onFocus(day);
      }}
      onKeyDown={event => {
        const step = ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 :
          ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 :
          event.key === "PageUp" ? -7 : event.key === "PageDown" ? 7 : 0;
        if (!step && !["Enter", " ", "Home", "End", "Escape"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (step) onRoam(supportedDay(markedDay + step * spaceDayMs));
        else if (event.key === "Enter" || event.key === " ") onFocus(day ?? markedDay);
        else if (event.key === "Home" || event.key === "End") onRoam(event.key === "Home" ? firstDay : lastDay);
        else onReset();
      }}>
      <desc id={description}>拖动圆点浏览，双击按日期聚焦，在线上滚动可浏览更早或更晚的日期</desc>
      <line className="knowledge-timeline-line" x1={start.x} y1={start.y} x2={end.x} y2={end.y} vectorEffect="non-scaling-stroke" />
      <line className="knowledge-timeline-hit" x1={start.x} y1={start.y} x2={end.x} y2={end.y} vectorEffect="non-scaling-stroke" />
      {marker && <g className="knowledge-timeline-marker" transform={`translate(${marker.x} ${marker.y})`}>
        <circle className="knowledge-timeline-marker-hit" r={17} />
        <circle className="knowledge-timeline-marker-ring" r={8} vectorEffect="non-scaling-stroke" />
        <circle className="knowledge-timeline-marker-dot" r={5} vectorEffect="non-scaling-stroke" />
        <text x={marker.x > 385 ? -10 : 10} y={-10} textAnchor={marker.x > 385 ? "end" : "start"}>
          {displaySpaceDate(markedDay)}
        </text>
      </g>}
    </g>
  );
}
