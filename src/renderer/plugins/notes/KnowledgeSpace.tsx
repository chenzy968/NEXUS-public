import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { Minus, Plus, RotateCcw, X } from "lucide-react";
import { textTerms, type KnowledgeGraph } from "../../../shared/knowledge";
import { createKnowledgeSimulation, graphLinkKey } from "../../../shared/knowledge-layout";
import { defaultSpaceCamera, displaySpaceDate, isInTimeWindow, recordedDay, relationshipWidth, spaceDayMs, spaceProjector, type SpaceCamera, type SpaceView } from "../../../shared/knowledge-space";
import { layoutCylinderSections, layoutSpaceLabels, layoutTimelineDepths, projectedNodeRadius, stableDepthFraction, timelineCameraDepth } from "../../../shared/knowledge-space-layout";
import { KnowledgeTimelineRail } from "./KnowledgeTimelineRail";
import { setKnowledgeFocusDays, useKnowledgeFocusDays } from "../../lib/knowledge-focus";
import "./knowledge-space.css";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;
const inputDate = (day: number) => new Date(day).toISOString().slice(0, 10);
const calendarDay = (day: number) => Math.round(day / spaceDayMs) * spaceDayMs;

function useGlide(target: number, duration: number, immediate = false) {
  const current = useRef(target);
  const [value, setValue] = useState(target);
  useEffect(() => {
    const from = current.current;
    if (from === target) return;
    if (immediate || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = target;
      setValue(target);
      return;
    }
    const started = performance.now();
    let frame = 0;
    function paint(now: number) {
      const fraction = clamp((now - started) / duration, 0, 1);
      current.current = fraction === 1 ? target : mix(from, target, 1 - (1 - fraction) ** 3);
      setValue(current.current);
      if (fraction < 1) frame = requestAnimationFrame(paint);
    }
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [target, duration, immediate]);
  return immediate ? target : value;
}

interface OrbitGesture {
  id: number;
  x: number; y: number;
  lastX: number; lastY: number; lastAt: number;
  vx: number; vy: number;
  camera: SpaceCamera;
  pan: boolean;
  moved: boolean;
}

export function KnowledgeSpace({ graph, selected, onSelect, onOpen }: {
  graph: KnowledgeGraph;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const flight = useRef(0);
  const drag = useRef<OrbitGesture | null>(null);
  const suppress = useRef(false);
  const help = useId();
  const [view, setView] = useState<SpaceView>("timeline");
  const [camera, setCamera] = useState(() => defaultSpaceCamera("timeline"));
  const [today] = useState(() => recordedDay(new Date().toISOString())!);
  const [cursorDay, setCursorDay] = useState(today);
  const [timelineMode, setTimelineMode] = useState<"overview" | "roam" | "focus">("overview");
  const radiusDays = useKnowledgeFocusDays();
  const [rangeInput, setRangeInput] = useState<string | null>(null);
  const [linkId, setLinkId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [hasShownNodes, setHasShownNodes] = useState(graph.nodes.length > 0);
  useEffect(() => {
    if (graph.nodes.length) setHasShownNodes(true);
  }, [graph.nodes.length]);
  const space = useMemo(() => {
    const { nodes, simulation } = createKnowledgeSimulation(graph);
    simulation.tick(nodes.length > 240 ? 52 : 90);
    const days = new Map(nodes.map((node) => [node.id, recordedDay(node.recordedAt)]));
    const extent = Math.max(85, ...nodes.map((node) => Math.hypot(node.x, node.y)));
    const sections = layoutCylinderSections(nodes, days, 152);
    const timeline = layoutTimelineDepths(days);
    const byId = new Map(nodes.map((node) => [node.id, new Set(textTerms(node.title + " " + node.excerpt))]));
    const pairs = new Map<string, { key: string; source: string; target: string; count: number }>();
    for (const link of graph.links) {
      const [a, b] = [link.source, link.target].sort();
      const key = graphLinkKey(a, b);
      const existing = pairs.get(key);
      if (existing) existing.count += link.count;
      else pairs.set(key, { key, ...link });
    }
    return {
      stops: timeline.stops,
      links: [...pairs.values()].map((link) => ({
        ...link, width: relationshipWidth(link.count, byId.get(link.source) ?? new Set(), byId.get(link.target) ?? new Set()),
      })),
      nodes: nodes.map((node) => {
        const day = days.get(node.id) ?? null;
        const x = node.x * 378 / extent, y = node.y * 264 / extent;
        const z = (stableDepthFraction(node.id) - 0.5) * 165;
        return { ...node, x, y, z, day, section: sections.get(node.id)!, timeDepth: timeline.positions.get(node.id)! };
      }),
    };
  }, [graph]);
  const isTimeline = view === "timeline";
  const focused = isTimeline && timelineMode === "focus";
  const roaming = isTimeline && timelineMode === "roam";
  const stops = space.stops.length ? space.stops : [{ day: today, depth: 0 }];
  const selectedDay = calendarDay(cursorDay);
  const visibleNodes = useMemo(() => focused
    ? space.nodes.filter(node => isInTimeWindow(node.day, selectedDay, radiusDays))
    : space.nodes, [focused, space.nodes, selectedDay, radiusDays]);
  const focusDepth = focused
    ? timelineCameraDepth(stops, cursorDay, visibleNodes.map(node => node.timeDepth))
    : roaming ? timelineCameraDepth(stops, cursorDay) : 0;
  const trackDepth = useGlide(focusDepth, 350, !hasShownNodes);
  const timelineBlend = useGlide(isTimeline ? 1 : 0, 365);
  const project = useMemo(() => spaceProjector(camera), [camera]);
  const nodes = useMemo(() => visibleNodes
    .filter(node => timelineBlend < 0.99 || Math.abs(node.timeDepth - trackDepth) < 1000)
    .map((node) => ({ node, ...project({
      x: mix(node.x, node.section.x, timelineBlend),
      y: mix(node.y, node.section.y, timelineBlend),
      z: mix(node.z, node.timeDepth - trackDepth, timelineBlend),
    }) }))
    .sort((a, b) => a.depth - b.depth), [visibleNodes, timelineBlend, trackDepth, project]);
  const byId = new Map(nodes.map((point) => [point.node.id, point]));
  const edges = space.links.flatMap((link) => {
    const source = byId.get(link.source), target = byId.get(link.target);
    if (!source || !target) return [];
    const crossDate = source.node.day !== null && target.node.day !== null && source.node.day !== target.node.day;
    return [{ source, target, crossDate, key: link.key, width: link.width }];
  });
  const activeLink = edges.find((edge) => edge.key === linkId);
  const related = useMemo(() => new Set(space.links.flatMap(edge => edge.source === selected ? [edge.target] :
    edge.target === selected ? [edge.source] : [])), [space.links, selected]);
  const linkSource = activeLink?.source.node.id, linkTarget = activeLink?.target.node.id;
  const activeIds = useMemo(() => [...new Set([hovered, selected, linkSource, linkTarget]
    .filter((id): id is string => Boolean(id)))], [hovered, selected, linkSource, linkTarget]);
  const [labels, setLabels] = useState<ReturnType<typeof layoutSpaceLabels>>(() => new Map());
  useEffect(() => {
    if (dragging) return;
    const settle = setTimeout(() => setLabels(layoutSpaceLabels(nodes, activeIds, related, false)), 115);
    return () => clearTimeout(settle);
  }, [nodes, activeIds, related, dragging]);
  useEffect(() => {
    if (focused && selected && !visibleNodes.some(node => node.id === selected)) onSelect(null);
  }, [focused, onSelect, selected, visibleNodes]);
  function clearSelectionOutside(day: number, range: number) {
    const current = selected && space.nodes.find((node) => node.id === selected);
    if (current && !isInTimeWindow(current.day, day, range)) onSelect(null);
  }

  function focusDay(day: number) {
    clearSelectionOutside(calendarDay(day), radiusDays);
    setTimelineMode("focus");
    setCursorDay(day);
    setLinkId(null);
  }

  const roamDay = useCallback((day: number) => {
    setTimelineMode("roam");
    setCursorDay(day);
  }, []);

  function showAll() {
    setTimelineMode("overview");
    setCursorDay(today);
  }

  function zoom(factor: number) {
    cancelAnimationFrame(flight.current);
    setCamera((previous) => ({ ...previous, zoom: clamp(previous.zoom * factor, .42, 3.4) }));
  }
  useEffect(() => {
    const element = svg.current;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 620 : 1);
      zoom(Math.exp(clamp(-pixels * .0018, -.55, .55)));
    };
    element?.addEventListener("wheel", wheel, { passive: false });
    return () => {
      element?.removeEventListener("wheel", wheel);
      cancelAnimationFrame(flight.current);
    };
  }, []);

  function turnTo(nextView: SpaceView) {
    cancelAnimationFrame(flight.current);
    setView(nextView);
    const next = defaultSpaceCamera(nextView);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setCamera(next);
      return;
    }
    const turn = Math.atan2(Math.sin(next.yaw - camera.yaw), Math.cos(next.yaw - camera.yaw));
    const started = performance.now();
    function paint(now: number) {
      const fraction = Math.min(1, (now - started) / 330);
      const progress = 1 - (1 - fraction) ** 3;
      const interpolate = (from: number, to: number) => from + (to - from) * progress;
      setCamera(fraction === 1 ? next : {
        yaw: camera.yaw + turn * progress,
        pitch: interpolate(camera.pitch, next.pitch),
        zoom: interpolate(camera.zoom, next.zoom),
        x: interpolate(camera.x, next.x),
        y: interpolate(camera.y, next.y),
      });
      if (fraction < 1) flight.current = requestAnimationFrame(paint);
    }
    flight.current = requestAnimationFrame(paint);
  }

  function press(event: PointerEvent<SVGSVGElement>) {
    if (drag.current || ![0, 1].includes(event.button)) return;
    cancelAnimationFrame(flight.current);
    suppress.current = false;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, camera,
      lastX: event.clientX, lastY: event.clientY, lastAt: event.timeStamp, vx: 0, vy: 0,
      pan: event.shiftKey || event.button === 1, moved: false };
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.x, dy = event.clientY - current.y;
    if (!current.moved && Math.hypot(dx, dy) < 4) return;
    if (!current.moved) {
      current.moved = true;
      setDragging(true);
      suppress.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const elapsed = Math.max(7, event.timeStamp - current.lastAt);
    current.vx = mix(current.vx, (event.clientX - current.lastX) / elapsed * .009, .44);
    current.vy = mix(current.vy, (event.clientY - current.lastY) / elapsed * .009, .44);
    current.lastX = event.clientX;
    current.lastY = event.clientY;
    current.lastAt = event.timeStamp;
    const scale = Math.max(960 / event.currentTarget.clientWidth, 620 / event.currentTarget.clientHeight);
    setCamera(current.pan
      ? { ...current.camera, x: current.camera.x + dx * scale, y: current.camera.y + dy * scale }
      : { ...current.camera, yaw: current.camera.yaw + dx * .009, pitch: clamp(current.camera.pitch + dy * .009, -1.42, 1.42) });
  }

  function release(event: PointerEvent<SVGSVGElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (event.type !== "pointerup" || !current.moved || current.pan || event.timeStamp - current.lastAt > 80 ||
        matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let vx = clamp(current.vx, -.008, .008), vy = clamp(current.vy, -.006, .006);
    let previous = performance.now();
    function coast(now: number) {
      const elapsed = clamp(now - previous, 0, 35);
      previous = now;
      const friction = Math.exp(-elapsed / 125);
      const dt = 125 * (1 - friction);
      const dx = vx * dt, dy = vy * dt;
      vx *= friction;
      vy *= friction;
      setCamera((camera) => ({
        ...camera, yaw: camera.yaw + dx, pitch: clamp(camera.pitch + dy, -1.42, 1.42),
      }));
      if (Math.hypot(vx, vy) > .00018) flight.current = requestAnimationFrame(coast);
    }
    if (Math.hypot(vx, vy) > .00018) flight.current = requestAnimationFrame(coast);
  }

  function selectNode(id: string) {
    setLinkId(null);
    onSelect(id);
  }

  function selectLink(id: string) {
    onSelect(null);
    setLinkId(id);
  }

  return (
    <section className="knowledge-space" data-view={view} aria-label="立体知识图谱">
      <div className="knowledge-space-switch" role="group" aria-label="图谱视角">
        <button type="button" aria-label="主题视图" aria-pressed={view === "topics"} onClick={() => turnTo("topics")}>主题</button>
        <button type="button" aria-label="时间轴视图" aria-pressed={view === "timeline"} onClick={() => turnTo("timeline")}>时间轴</button>
      </div>
      <svg ref={svg} viewBox="-480 -310 960 620" tabIndex={0} data-dragging={dragging || undefined}
        aria-label="可旋转的立体知识图谱" aria-describedby={help}
        onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={release}
        onLostPointerCapture={release} onPointerLeave={(event) => { if (!dragging) release(event); }}
        onClick={() => { if (!suppress.current) { setLinkId(null); onSelect(null); } }}
        onKeyDown={(event) => {
          if (event.key === "+" || event.key === "=") { event.preventDefault(); zoom(1.2); }
          if (event.key === "-") { event.preventDefault(); zoom(1 / 1.2); }
          if (event.key === "Home") { event.preventDefault(); turnTo(view); }
          if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
            event.preventDefault();
            cancelAnimationFrame(flight.current);
            setCamera((previous) => ({
              ...previous,
              yaw: previous.yaw + (event.key === "ArrowLeft" ? -.14 : event.key === "ArrowRight" ? .14 : 0),
              pitch: clamp(previous.pitch + (event.key === "ArrowUp" ? -.14 : event.key === "ArrowDown" ? .14 : 0), -1.42, 1.42),
            }));
          }
        }}>
        {edges.map(({ key, source, target, crossDate, width }) => (
          <g key={key} data-cross-date={crossDate || undefined} className="knowledge-space-edge"
            data-focused={key === linkId || source.node.id === selected || target.node.id === selected || undefined}
            role="button" tabIndex={0} aria-label={`${source.node.title}关联${target.node.title}${crossDate ? "，跨日期" : ""}`}
            onClick={(event) => { event.stopPropagation(); if (!event.detail || !suppress.current) selectLink(key); }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectLink(key); }
            }}>
            <title>{source.node.title} · {target.node.title}</title>
            <line className="knowledge-space-edge-ink" strokeWidth={width} x1={source.x} y1={source.y} x2={target.x} y2={target.y} />
            <path className="knowledge-space-edge-hit" d={`M${source.x},${source.y} L${target.x},${target.y}`} />
          </g>
        ))}
        {nodes.map(point => {
          const { node, x, y, depth } = point;
          const radius = projectedNodeRadius(point);
          const active = node.id === selected || activeLink?.source.node.id === node.id || activeLink?.target.node.id === node.id;
          const label = labels.get(node.id);
          return <g key={node.id} className="knowledge-space-node" data-selected={active || undefined} data-depth={depth}
            transform={`translate(${x} ${y})`} role="button" tabIndex={0} aria-label={node.title}
            onPointerEnter={() => setHovered(node.id)} onPointerLeave={() => setHovered(null)}
            onFocus={() => setHovered(node.id)} onBlur={() => setHovered(null)}
            onClick={(event) => { event.stopPropagation(); if (!event.detail || !suppress.current) selectNode(node.id); }}
            onDoubleClick={(event) => { event.stopPropagation(); if (!suppress.current) onOpen(node.id); }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectNode(node.id); }
            }}>
            <title>{node.title} · {node.day === null ? "未标日期" : displaySpaceDate(node.day)}</title>
            <circle className="knowledge-space-node-halo" r={radius + 2.6} />
            <circle className="knowledge-space-node-body" r={radius} />
            {label && <text x={label.x} y={label.y} textAnchor={label.anchor}>{label.title}</text>}
          </g>;
        })}
        {isTimeline && <KnowledgeTimelineRail project={project} stops={stops} today={today}
          day={timelineMode === "overview" ? null : cursorDay} focused={focused}
          onRoam={roamDay} onFocus={focusDay} onReset={showAll}
          onBegin={() => cancelAnimationFrame(flight.current)} />}
      </svg>
      {!nodes.length && <p className="knowledge-space-empty">{focused ? "所选时间范围内暂无记录" : roaming ? "当前视野内暂无节点" : "暂无匹配的主题"}</p>}
      <div className="knowledge-space-controls" role="group" aria-label="缩放与重置">
        <button type="button" aria-label="缩小图谱" onClick={() => zoom(1 / 1.2)}><Minus size={16} /></button>
        <button type="button" aria-label="放大图谱" onClick={() => zoom(1.2)}><Plus size={16} /></button>
        <button type="button" aria-label="重置视角" onClick={() => turnTo(view)}><RotateCcw size={14} /></button>
      </div>
      <span id={help} className="knowledge-space-help">拖动旋转 · 滚轮缩放 · Shift 拖动平移</span>
      {isTimeline && <>
        <div className="knowledge-timebar">
        <div className="knowledge-timebar-top">
          <div className="knowledge-timebar-date">
            <input type="date" aria-label="时间轴日期" value={inputDate(selectedDay)} onChange={(event) => {
              const next = Date.parse(event.target.value + "T00:00:00Z");
              if (Number.isFinite(next)) focusDay(next);
            }} />
            <button type="button" onClick={() => focusDay(today)}>今天</button>
            <button type="button" aria-label="全部节点" aria-pressed={timelineMode === "overview"} onClick={showAll}>全部</button>
          </div>
          <label className="knowledge-timebar-range">±
            <input type="number" min={1} max={3650} step={1} aria-label="前后显示天数" value={rangeInput ?? radiusDays}
              onChange={(event) => {
                const value = event.target.value;
                setRangeInput(value);
                setKnowledgeFocusDays(Number(value));
              }}
              onBlur={() => setRangeInput(null)} />
            天
          </label>
        </div>
        </div>
      </>}
      {activeLink && <div className="knowledge-space-link">
        <header><strong>{activeLink.crossDate ? "跨日期关联" : "主题关联"}</strong>
          <button type="button" aria-label="关闭关联详情" onClick={() => setLinkId(null)}><X size={14} /></button>
        </header>
        {[activeLink.source.node, activeLink.target.node].map((node) => <button key={node.id} type="button"
          onClick={() => selectNode(node.id)}>
          <span>{node.title}</span><small>{node.day === null ? "未标日期" : displaySpaceDate(node.day)}</small>
        </button>)}
      </div>}
    </section>
  );
}
