import {
  clamp,
  sanitizeLayoutDocument,
  type GridRect,
  type LayoutDocument,
  type SurfaceId,
  type SurfaceLayout
} from "../../shared/layout";
import { widgetById } from "../plugins/registry";
import type { WidgetDefinition } from "../plugin-api";

function constrainSurface(
  surface: SurfaceLayout,
  kind: SurfaceId,
  definitions: ReadonlyMap<string, WidgetDefinition>
): SurfaceLayout {
  const items = surface.items.map((item) => {
    const spec = definitions.get(item.widgetId)?.surfaces[kind];
    if (!spec) return item;
    const width = clamp(
      item.rect.w,
      Math.min(spec.minW, surface.canvas.width),
      Math.min(spec.maxW ?? surface.canvas.width, surface.canvas.width)
    );
    const height = clamp(
      item.rect.h,
      Math.min(spec.minH, surface.canvas.height),
      Math.min(spec.maxH ?? surface.canvas.height, surface.canvas.height)
    );
    const rect: GridRect = {
      x: clamp(item.rect.x, 0, Math.max(0, surface.canvas.width - width)),
      y: clamp(item.rect.y, 0, Math.max(0, surface.canvas.height - height)),
      w: width,
      h: height
    };
    return { ...item, rect };
  });

  return {
    ...surface,
    items
  };
}

export function constrainLayoutToWidgets(
  layout: LayoutDocument,
  definitions: ReadonlyMap<string, WidgetDefinition> = widgetById
): LayoutDocument {
  return sanitizeLayoutDocument({
    ...layout,
    compact: constrainSurface(layout.compact, "compact", definitions),
    expanded: constrainSurface(layout.expanded, "expanded", definitions)
  });
}
