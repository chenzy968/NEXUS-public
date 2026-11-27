import { cylinderSection, spaceDayMs } from "./knowledge-space.ts";

interface SectionPoint { id: string; x: number; y: number }

export function stableDepthFraction(id: string) {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  return (hash >>> 0) / 0x100000000;
}

export function layoutTimelineDepths(days: ReadonlyMap<string, number | null>, minimumHalfDepth = 376) {
  const groups = new Map<number, string[]>();
  const positions = new Map<string, number>();
  for (const [id, day] of days) {
    if (day === null) {
      positions.set(id, (stableDepthFraction(id) - 0.5) * 130);
      continue;
    }
    const group = groups.get(day) ?? [];
    group.push(id);
    groups.set(day, group);
  }
  const ordered = [...groups].sort(([a], [b]) => a - b);
  const first = ordered[0]?.[0] ?? 0;
  const span = (ordered.at(-1)?.[0] ?? first) - first;
  const count = days.size - positions.size;
  const halfDepth = Math.max(minimumHalfDepth, span / spaceDayMs * 4, count * 5);
  const boundaries = [0];
  let cumulative = 0;
  for (let index = 0; index < ordered.length - 1; index++) {
    cumulative += ordered[index][1].length;
    const midpoint = ((ordered[index][0] + ordered[index + 1][0]) / 2 - first) / span;
    boundaries.push(0.45 * midpoint + 0.45 * cumulative / count + 0.10 * (index + 1) / ordered.length);
  }
  boundaries.push(1);
  const stops: { day: number; depth: number }[] = [];
  const toDepth = (position: number) => (position - 0.5) * 2 * halfDepth;
  ordered.forEach(([day, ids], index) => {
    const left = boundaries[index], right = boundaries[index + 1];
    const ideal = span ? (day - first) / span : 0.5;
    const halfBand = ids.length === 1 ? 0 : (right - left) * (0.28 + 0.20 * (1 - Math.exp(-(ids.length - 1) / 7)));
    const center = Math.min(right - halfBand, Math.max(left + halfBand, ideal));
    stops.push({ day, depth: toDepth(center) });
    const sorted = ids.map(id => ({ id, seed: stableDepthFraction(id) })).sort((a, b) => a.seed - b.seed);
    sorted.forEach(({ id, seed }, offset) => {
      const withinDay = sorted.length === 1 ? 0 : (offset + 0.12 + 0.76 * seed) / sorted.length * 2 - 1;
      positions.set(id, toDepth(center + withinDay * halfBand));
    });
  });
  return { positions, stops };
}

function timelineUnitsPerDay(first: { day: number; depth: number }, last: { day: number; depth: number }) {
  return Math.max(8, (last.depth - first.depth) / Math.max(1, (last.day - first.day) / spaceDayMs));
}

export function timelineDayAtDepth(stops: readonly { day: number; depth: number }[], depth: number) {
  if (!stops.length) return 0;
  const first = stops[0], last = stops.at(-1)!;
  const nextIndex = stops.findIndex(stop => stop.depth >= depth);
  if (nextIndex > 0) {
    const previous = stops[nextIndex - 1], next = stops[nextIndex];
    return previous.day + (next.day - previous.day) * (depth - previous.depth) / (next.depth - previous.depth);
  }
  const end = nextIndex === 0 ? first : last;
  return end.day + (depth - end.depth) / timelineUnitsPerDay(first, last) * spaceDayMs;
}

export function timelineCameraDepth(
  stops: readonly { day: number; depth: number }[],
  day: number,
  visible?: readonly number[],
) {
  if (!stops.length) return 0;
  const first = stops[0], last = stops.at(-1)!;
  const nextIndex = stops.findIndex(stop => stop.day >= day);
  const unitPerDay = timelineUnitsPerDay(first, last);
  let target = last.depth + (day - last.day) / spaceDayMs * unitPerDay;
  if (nextIndex === 0) target = first.depth + (day - first.day) / spaceDayMs * unitPerDay;
  if (nextIndex > 0) {
    const previous = stops[nextIndex - 1], next = stops[nextIndex];
    const progress = (day - previous.day) / (next.day - previous.day);
    target = previous.depth + (next.depth - previous.depth) * progress;
  }
  if (!visible?.length) return target;
  const frameRadius = 410;
  const minCenter = Math.max(...visible) - frameRadius;
  const maxCenter = Math.min(...visible) + frameRadius;
  return minCenter <= maxCenter ? Math.min(maxCenter, Math.max(minCenter, target)) : target;
}

export function layoutCylinderSections(points: SectionPoint[], days: ReadonlyMap<string, number | null>, radius: number) {
  const groups = new Map<number | null, { id: string; x: number; y: number }[]>();
  const sections = new Map<string, { x: number; y: number }>();
  const ordered = points.map(point => ({ point, length: Math.hypot(point.x, point.y) }))
    .sort((a, b) => a.length - b.length);
  const extent = Math.max(1, ordered.at(-1)?.length ?? 0);
  ordered.forEach(({ point, length }, index) => {
    const day = days.get(point.id) ?? null;
    const section = groups.get(day) ?? [];
    const quantile = ((index + 0.5) / ordered.length) ** 0.72;
    const distance = radius * (0.08 + 0.90 * (0.76 * quantile + 0.24 * length / extent));
    section.push({ id: point.id, ...cylinderSection(point.x, point.y, distance) });
    groups.set(day, section);
  });

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (const group of groups.values()) {
    const occupied = createOccupancy();
    const gap = Math.min(radius * 0.17, radius / Math.sqrt(group.length));
    const bounds = (x: number, y: number) => ({ x: x - gap / 2, y: y - gap / 2, width: gap, height: gap });
    for (const point of group) {
      let { x, y } = point;
      if (occupied.obstructed(bounds(x, y))) {
        const angle = Math.atan2(y, x);
        for (let attempt = 1; attempt <= 32; attempt++) {
          const offset = gap * Math.sqrt(attempt) / 2;
          const direction = angle + attempt * goldenAngle;
          const candidateX = x + offset * Math.cos(direction);
          const candidateY = y + offset * Math.sin(direction);
          if (Math.hypot(candidateX, candidateY) > radius || occupied.obstructed(bounds(candidateX, candidateY))) continue;
          x = candidateX;
          y = candidateY;
          break;
        }
      }
      occupied.insert(bounds(x, y));
      sections.set(point.id, { x, y });
    }
  }
  return sections;
}

interface ProjectedPoint {
  node: { id: string; title: string; radius: number; references: number };
  x: number;
  y: number;
  scale: number;
}
interface Rect { x: number; y: number; width: number; height: number }
interface Label { x: number; y: number; anchor: "middle" | "start" | "end"; title: string }

export const projectedNodeRadius = ({ node, scale }: ProjectedPoint) =>
  Math.min(13, Math.max(4, node.radius * scale * 0.58));

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function createOccupancy() {
  const cells = new Map<number, Rect[]>();
  const stride = 32;
  const cellSize = 64;
  function keys(rect: Rect) {
    const result: number[] = [];
    const xLimit = Math.floor((rect.x + rect.width) / cellSize);
    const yLimit = Math.floor((rect.y + rect.height) / cellSize);
    for (let y = Math.floor(rect.y / cellSize); y <= yLimit; y++) {
      for (let x = Math.floor(rect.x / cellSize); x <= xLimit; x++) result.push(y * stride + x);
    }
    return result;
  }
  return {
    insert(rect: Rect) {
      for (const key of keys(rect)) {
        const occupants = cells.get(key);
        if (occupants) occupants.push(rect);
        else cells.set(key, [rect]);
      }
    },
    obstructed(rect: Rect) {
      return keys(rect).some(key => cells.get(key)?.some(other => overlaps(rect, other)));
    },
  };
}

export function layoutSpaceLabels(points: ProjectedPoint[], active: readonly string[], related: ReadonlySet<string>, dragging: boolean) {
  const priority = new Map(active.map((id, index) => [id, active.length - index]));
  const rank = (point: ProjectedPoint) => (priority.get(point.node.id) ?? 0) * 2 + Number(related.has(point.node.id));
  const occupancy = createOccupancy();
  const visible = points.filter(({ x, y }) => Math.abs(x) <= 500 && Math.abs(y) <= 330);
  for (const point of visible) {
    const r = projectedNodeRadius(point) + 3;
    occupancy.insert({ x: point.x - r, y: point.y - r, width: 2 * r, height: 2 * r });
  }
  const labels = new Map<string, Label>();
  const ordered = visible.sort((a, b) => rank(b) - rank(a) || b.node.references - a.node.references);
  for (const point of ordered) {
    const { node, x, y } = point;
    if (dragging && !priority.has(node.id)) continue;
    const title = node.title.length > 18 ? node.title.slice(0, 17) + "…" : node.title;
    const width = Array.from(title).reduce((sum, char) => sum + (char.codePointAt(0)! > 127 ? 10.3 : 6.8), 6);
    const radius = projectedNodeRadius(point);
    const options: Label[] = [
      { title, x: 0, y: radius + 15, anchor: "middle" },
      { title, x: 0, y: -radius - 10, anchor: "middle" },
      { title, x: radius + 8, y: 3.5, anchor: "start" },
      { title, x: -radius - 8, y: 3.5, anchor: "end" },
    ];
    for (const label of options) {
      const shift = label.anchor === "middle" ? width / 2 : label.anchor === "end" ? width - 3 : 3;
      const rect = { x: x + label.x - shift, y: y + label.y - 12, width, height: 17 };
      if (rect.x < -470 || rect.x + width > 470 || rect.y < -300 || rect.y + rect.height > 300) continue;
      if (occupancy.obstructed(rect)) continue;
      occupancy.insert(rect);
      labels.set(node.id, label);
      break;
    }
  }
  return labels;
}
