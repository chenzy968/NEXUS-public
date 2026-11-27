export interface SpacePoint { x: number; y: number; z: number }
export interface SpaceCamera { yaw: number; pitch: number; zoom: number; x: number; y: number }
export type SpaceView = "topics" | "timeline";

export const spaceDayMs = 86_400_000;
const dateKey = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});

export function recordedDay(iso?: string): number | null {
  if (!iso || !Number.isFinite(Date.parse(iso))) return null;
  return Date.parse(dateKey.format(new Date(iso)) + "T00:00:00Z");
}

export function displaySpaceDate(day: number) {
  return new Date(day).toISOString().slice(0, 10).replaceAll("-", ".");
}

export function createTimeline(days: readonly (number | null)[]) {
  const sorted = [...new Set(days.filter((day): day is number => day !== null))].sort((a, b) => a - b);
  const start = sorted[0] ?? 0;
  const range = (sorted.at(-1) ?? start) - start;
  const depth = (day: number | null) => day === null ? (sorted.length ? -313 : 0)
    : range ? ((day - start) / range - 0.5) * 480 : 0;
  const markers = sorted.length <= 5 ? sorted : Array.from({ length: 5 }, (_, index) =>
    start + Math.round((range / spaceDayMs) * index / 4) * spaceDayMs);
  return { depth, markers: markers.map((day) => ({ day, z: depth(day) })) };
}

export function defaultSpaceCamera(view: SpaceView): SpaceCamera {
  return { yaw: view === "timeline" ? 1.06 : -.38, pitch: view === "timeline" ? .26 : .28, zoom: 1, x: 0, y: 0 };
}

export function isInTimeWindow(day: number | null, center: number, radiusDays: number) {
  return day !== null && Math.abs(day - center) <= radiusDays * spaceDayMs;
}

export function timeDepth(day: number, center: number, radiusDays: number) {
  return (day - center) / spaceDayMs * 292 / radiusDays;
}

export function cylinderSection(x: number, y: number, radius: number) {
  const angle = Math.atan2(y, x);
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
}

export function overviewRadius(days: readonly (number | null)[], center: number) {
  return Math.max(1, ...days.map((day) => day === null ? 0 : Math.abs(day - center) / spaceDayMs));
}

export function relationshipWidth(references: number, a: ReadonlySet<string>, b: ReadonlySet<string>) {
  let common = 0;
  for (const term of a) if (b.has(term)) common++;
  const similarity = common / Math.sqrt(Math.max(1, a.size * b.size));
  return Math.min(4.6, .7 + Math.log2(Math.max(1, references)) * .82 + similarity * 2.1);
}

export function spaceProjector(camera: SpaceCamera) {
  const cy = Math.cos(camera.yaw), sy = Math.sin(camera.yaw);
  const cp = Math.cos(camera.pitch), sp = Math.sin(camera.pitch);
  const focal = 1020;
  return ({ x, y, z }: SpacePoint) => {
    const across = x * cy + z * sy;
    const turned = z * cy - x * sy;
    const height = y * cp - turned * sp;
    const depth = y * sp + turned * cp;
    const scale = focal / Math.max(focal * .35, focal - depth) * camera.zoom;
    return { x: across * scale + camera.x, y: height * scale + camera.y, depth, scale };
  };
}
