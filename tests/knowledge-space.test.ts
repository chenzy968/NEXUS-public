import assert from "node:assert/strict";
import test from "node:test";
import { createTimeline, cylinderSection, defaultSpaceCamera, isInTimeWindow, overviewRadius, recordedDay, relationshipWidth, spaceDayMs, spaceProjector, timeDepth } from "../src/shared/knowledge-space.ts";
import { layoutCylinderSections, layoutTimelineDepths, timelineCameraDepth, timelineDayAtDepth } from "../src/shared/knowledge-space-layout.ts";

test("same recorded day shares one time plane and future records have greater depth", () => {
  const first = recordedDay("2026-10-01T00:00:00+08:00")!;
  const same = recordedDay("2026-10-01T12:30:00+08:00")!;
  const second = recordedDay("2026-10-02T10:30:00+08:00")!;
  const future = recordedDay("2026-10-04T10:30:00+08:00")!;
  const timeline = createTimeline([future, first, same, second, null]);
  assert.equal(first, same);
  assert.equal(timeline.markers.length, 3);
  assert.ok(timeline.depth(first) < timeline.depth(second));
  assert.equal(timeline.depth(future) - timeline.depth(second), 2 * (timeline.depth(second) - timeline.depth(first)));
  assert.ok(timeline.depth(null) < timeline.depth(first));
  assert.equal(recordedDay("invalid"), null);
});

test("orbiting the camera changes perspective and projects time along the timeline view", () => {
  const earlier = { x: 0, y: 20, z: -240 }, later = { x: 0, y: 20, z: 240 };
  const side = spaceProjector(defaultSpaceCamera("timeline"));
  const front = spaceProjector({ yaw: 0, pitch: 0, zoom: 1, x: 0, y: 0 });
  assert.ok(front(later).scale > front(earlier).scale);
  assert.ok(side(later).x > side(earlier).x);
  const reverse = spaceProjector({ ...defaultSpaceCamera("timeline"), yaw: -1.03 });
  assert.ok(reverse(later).x < reverse(earlier).x);
});

test("the timeline window includes its exact boundaries and moves relative to the focus day", () => {
  const focus = recordedDay("2026-11-23T10:00:00+08:00")!;
  const before = focus - 7 * spaceDayMs, after = focus + 7 * spaceDayMs;
  assert.ok(isInTimeWindow(before, focus, 7));
  assert.ok(isInTimeWindow(after, focus, 7));
  assert.equal(isInTimeWindow(after + spaceDayMs, focus, 7), false);
  assert.equal(isInTimeWindow(null, focus, 7), false);
  assert.equal(timeDepth(focus, focus, 7), 0);
  assert.ok(timeDepth(after, focus + spaceDayMs, 7) < timeDepth(after, focus, 7));
});

test("explicit references and text similarity both increase relationship width", () => {
  const lhs = new Set(["周报", "联调"]);
  const unrelated = new Set(["界面"]);
  const shared = new Set(["周报", "提交"]);
  assert.ok(relationshipWidth(2, lhs, unrelated) > relationshipWidth(1, lhs, unrelated));
  assert.ok(relationshipWidth(1, lhs, shared) > relationshipWidth(1, lhs, unrelated));
});

test("the overview keeps distant dates inside the cylinder while centered on today", () => {
  const today = recordedDay("2026-11-23T10:00:00+08:00")!;
  const days = [today - 284 * spaceDayMs, today, today + 40 * spaceDayMs, null];
  const span = overviewRadius(days, today);
  assert.equal(span, 284);
  assert.equal(timeDepth(today, today, span), 0);
  assert.ok(days.every((day) => day === null || Math.abs(timeDepth(day, today, span)) <= 292));
});

test("cylindrical placement preserves topic direction around the time axis", () => {
  for (const [x, y] of [[12, 8], [-3, 7], [5, -4], [0, 0]]) {
    const point = cylinderSection(x, y, 129);
    assert.ok(Math.abs(Math.hypot(point.x, point.y) - 129) < 1e-9);
    assert.ok(Math.abs(point.x * y - point.y * x) < 1e-9);
    assert.ok(point.x * x + point.y * y >= 0);
  }
});

test("a dense day fills the interior of its section as well as the perimeter", () => {
  const points = Array.from({ length: 36 }, (_, index) => ({
    id: String(index),
    x: 100 * Math.cos(index * 2.4),
    y: 100 * Math.sin(index * 2.4),
  }));
  const day = recordedDay("2026-11-23T12:00:00+08:00")!;
  const days = new Map(points.map(point => [point.id, day]));
  const radius = 169;
  const positions = layoutCylinderSections(points, days, radius);
  const distances = [...positions.values()].map(point => Math.hypot(point.x, point.y));
  assert.equal(positions.size, points.length);
  assert.ok(distances.every(distance => distance <= radius));
  assert.ok(distances.filter(distance => distance < radius * 0.5).length >= 5);
  assert.ok(distances.filter(distance => distance > radius * 0.8).length >= 5);
  assert.equal(new Set([...positions.values()].map(point => `${point.x},${point.y}`)).size, points.length);
});

test("the full timeline spreads uneven date groups through the depth in date order", () => {
  const day = recordedDay("2026-11-15T12:00:00+08:00")!;
  const groups = [5, 7, 37].map((count, index) =>
    Array.from({ length: count }, (_, offset) => [`${index}:${offset}`, day + [0, 1, 8][index] * spaceDayMs] as const));
  const days = new Map(groups.flat());
  const { positions, stops } = layoutTimelineDepths(days, 270);
  const depths = groups.map(group => group.map(([id]) => positions.get(id)!));
  assert.equal(positions.size, days.size);
  assert.equal(new Set(depths.flat()).size, days.size);
  assert.ok(Math.max(...depths[0]) < Math.min(...depths[1]));
  assert.ok(Math.max(...depths[1]) < Math.min(...depths[2]));
  assert.ok(depths.flat().filter(depth => Math.abs(depth) < 135).length >= 14);
  assert.ok(new Set(depths.flat().map(depth => Math.floor((depth + 270) / 67.5))).size >= 7);
  assert.deepEqual(layoutTimelineDepths(days, 270).positions, positions);
  const before = timelineCameraDepth(stops, day, depths.flat());
  const after = timelineCameraDepth(stops, day + 8 * spaceDayMs, depths.flat());
  assert.ok(after > before);
  assert.ok(depths.flat().every(depth => Math.abs(depth - after) <= 410));
});

test("a growing timeline increases its length and can be browsed past its current records", () => {
  const start = recordedDay("2026-11-15T12:00:00+08:00")!;
  const end = start + 365 * spaceDayMs;
  const { positions, stops } = layoutTimelineDepths(new Map([["first", start], ["last", end]]));
  assert.ok(positions.get("last")! - positions.get("first")! > 752);
  assert.ok(timelineCameraDepth(stops, start - 7 * spaceDayMs) < positions.get("first")!);
  assert.ok(timelineCameraDepth(stops, end + 7 * spaceDayMs) > positions.get("last")!);
  for (const day of [start - 7 * spaceDayMs, start, start + 0.6 * spaceDayMs, end, end + 7 * spaceDayMs]) {
    assert.ok(Math.abs(timelineDayAtDepth(stops, timelineCameraDepth(stops, day)) - day) < 1);
  }
});
