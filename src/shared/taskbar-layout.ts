import type { LayoutItem, LayoutDocument, LayoutTarget, SurfaceLayout } from "./layout";

export function deriveTaskbarSurface(source: SurfaceLayout, width: number, height: number): SurfaceLayout {
  const ids = ["island.next-class", "hardware.monitor", "ai.assistant"];
  let items = ids.map(id => source.items.find(item => item.widgetId === id)).filter((item): item is LayoutItem => !!item && item.visible);
  if (width < 220) items = [];
  else if (width < 300 && items.some(item=>item.widgetId==="hardware.monitor")) items=items.filter(item=>item.widgetId!=="island.next-class");
  const available = width - 40 - Math.max(0, items.length - 1) * 8;
  const hasAi = items.some(item => item.widgetId === "ai.assistant"), hasHardware = items.some(item => item.widgetId === "hardware.monitor"), hasNext = items.some(item => item.widgetId === "island.next-class");
  const flexible = available - (hasAi ? 32 : 0);
  const hardwareWidth = hasNext ? Math.max(150, Math.min(280, Math.round(flexible * 0.63))) : flexible;
  let x = 28;
  return {
    canvas: { ...source.canvas, width: Math.round(width), height: Math.round(height), radius: Math.min(source.canvas.radius, 11), gridSize: 1, allowOverlap: false },
    items: items.map(item => {
      const w = item.widgetId === "ai.assistant" ? 32 : item.widgetId === "hardware.monitor" ? hardwareWidth : flexible - (hasHardware ? hardwareWidth : 0);
      const next = { ...item, instanceId: `taskbar-${item.instanceId}`, rect: { x, y: Math.floor((height - 24) / 2) - 1, w, h: 24 } };
      x += w + 8;
      return next;
    })
  };
}

export function validateTargetLayout(layout: LayoutDocument, target: LayoutTarget): LayoutDocument {
  if (target === "taskbar" && (layout.compact.canvas.width > 1000 || layout.compact.canvas.height > 48)) throw new Error("任务栏画布宽度上限为 1000px，高度为 28–48px。");
  if (target === "island" && (layout.compact.canvas.height < 32 || layout.expanded.canvas.height < 32)) throw new Error("灵动岛画布高度至少为 32px。");
  return layout;
}
