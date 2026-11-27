import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { calendarAxisLabels, type CalendarAxisNode } from "../../../shared/calendar-display";
import { chinaDate } from "../../../shared/timetable";

export const CALENDAR_AXIS_WIDTH = 72;
export function useCalendarToday(): string {
  const [today, setToday] = useState(() => chinaDate(new Date()));
  useEffect(() => {
    const refresh = () => setToday(chinaDate(new Date()));
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  return today;
}

export function useCalendarColumnMotion(board: RefObject<HTMLDivElement | null>, layoutKey: string) {
  const previous = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const surface = board.current;
    if (!surface) { previous.current.clear(); return; }
    const columns = surface.querySelectorAll<HTMLElement>("[data-calendar-column]");
    const next = new Map<string, number>();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const origin = surface.getBoundingClientRect().left;
    for (const column of columns) {
      for (const animation of column.getAnimations()) animation.cancel();
      const left = column.getBoundingClientRect().left - origin;
      const key = column.dataset.calendarColumn!;
      const before = previous.current.get(key);
      next.set(key, left);
      if (!reduced && before !== undefined && Math.abs(before - left) > .5) column.animate([
        { transform: `translateX(${before - left}px)` }, { transform: "translateX(0)" }
      ], { duration: 420, easing: "cubic-bezier(.2,.8,.2,1)" });
    }
    previous.current = next;
    let width = surface.clientWidth;
    const observer = new ResizeObserver(() => {
      if (surface.clientWidth === width) return;
      width = surface.clientWidth;
      const origin = surface.getBoundingClientRect().left;
      const resized = new Map<string, number>();
      for (const column of columns) {
        for (const animation of column.getAnimations()) animation.cancel();
        resized.set(column.dataset.calendarColumn!, column.getBoundingClientRect().left - origin);
      }
      previous.current = resized;
    });
    observer.observe(surface);
    return () => observer.disconnect();
  }, [board, layoutKey]);
}

export function CalendarTimeAxis({ nodes, rowAt, column, label, layoutKey }: {
  nodes: CalendarAxisNode[]; rowAt(time: string): number; column: number; label: string; layoutKey: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [geometry, setGeometry] = useState<{ height: number; positions: number[] }>({ height: 0, positions: [] });
  useLayoutEffect(() => {
    const node = root.current!;
    let frame = 0;
    const measure = () => {
      const height = node.getBoundingClientRect().height;
      const positions = [...node.querySelectorAll<HTMLElement>(".calendar-axis-anchor")].map(anchor => anchor.offsetTop + 2);
      setGeometry(previous => previous.height === height && previous.positions.join(",") === positions.join(",") ? previous : { height, positions });
    };
    measure();
    const observer = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); });
    observer.observe(node);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [nodes, layoutKey]);
  const labels = calendarAxisLabels(geometry.positions, geometry.height);
  return <div ref={root} className="calendar-dynamic-axis" data-calendar-column="axis" data-axis-label={label} style={{ gridColumn: column }}>
    {nodes.map(node => <span className="calendar-axis-anchor" key={node.time} data-time={node.time} style={{ gridRow: rowAt(node.time) }} />)}
    {geometry.height > 0 ? <svg className="calendar-axis-vector" width={CALENDAR_AXIS_WIDTH} height={geometry.height} viewBox={`0 0 ${CALENDAR_AXIS_WIDTH} ${geometry.height}`} role="img" aria-label={`${label}的安排时间轴`}>
      <path className="calendar-axis-spine" d={`M64 3 L64 ${Math.max(3, geometry.height - 6)}`} vectorEffect="non-scaling-stroke" />
      {nodes.map((node, index) => {
        const y = geometry.positions[index], labelY = labels[index];
        if (y === undefined) return null;
        return <g className="calendar-axis-node" key={node.time} data-node-time={node.time} data-node-y={y}>
          <title>{node.time}{node.starts ? ` · ${node.starts} 项开始` : ""}{node.ends ? ` · ${node.ends} 项结束` : ""}</title>
          <path className="calendar-axis-leader" d={`M64 ${y} C58 ${y} 58 ${labelY} 53 ${labelY}`} vectorEffect="non-scaling-stroke" />
          <circle className={node.starts ? "is-start" : "is-end"} cx={64} cy={y} r={2.8} vectorEffect="non-scaling-stroke" />
          <text x={49} y={labelY} textAnchor="end" dominantBaseline="central" data-time={node.time}>{node.time}</text>
        </g>;
      })}
    </svg> : null}
    {!nodes.length ? <span className="calendar-axis-empty">无安排</span> : null}
  </div>;
}
