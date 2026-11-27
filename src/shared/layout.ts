import { z } from "zod";

export const SURFACES = ["compact", "expanded"] as const;
export type SurfaceId = (typeof SURFACES)[number];
export const layoutTargetSchema = z.enum(["island", "taskbar"]);
export type LayoutTarget = z.infer<typeof layoutTargetSchema>;

export const gridRectSchema = z
  .object({
    x: z.number().int().min(0).max(4000),
    y: z.number().int().min(0).max(4000),
    w: z.number().int().min(1).max(4000),
    h: z.number().int().min(1).max(4000)
  })
  .strict();

export type GridRect = z.infer<typeof gridRectSchema>;

export const canvasSettingsSchema = z
  .object({
    width: z.number().int().min(200).max(1400),
    height: z.number().int().min(28).max(900),
    radius: z.number().min(0).max(160),
    opacity: z.number().min(0).max(1),
    backgroundMode: z.enum(["transparent", "glass", "solid"]).optional(),
    backgroundColor: z.string().regex(/^#[a-f0-9]{6}$/i).optional(),
    textColor: z.string().regex(/^#[a-f0-9]{6}$/i).optional(),
    blur: z.number().min(0).max(80),
    gridSize: z.number().int().min(1).max(64),
    allowOverlap: z.boolean()
  })
  .strict();

export type CanvasSettings = z.infer<typeof canvasSettingsSchema>;

export const typographyStyleSchema = z
  .object({
    fontFamily: z.string().trim().min(1).max(160).optional(),
    fontSize: z.number().min(6).max(96).optional(),
    fontWeight: z.number().int().min(100).max(900).optional()
  })
  .strict();

export type TypographyStyle = z.infer<typeof typographyStyleSchema>;

export const layoutItemSchema = z
  .object({
    instanceId: z.string().min(1).max(120),
    widgetId: z.string().min(1).max(160),
    rect: gridRectSchema,
    visible: z.boolean(),
    locked: z.boolean(),
    zIndex: z.number().int().min(0).max(999),
    props: z.record(z.string(), z.unknown()),
    typography: z.record(z.string(), typographyStyleSchema).default({})
  })
  .strict();

export type LayoutItem = z.infer<typeof layoutItemSchema>;

export const surfaceLayoutSchema = z
  .object({
    canvas: canvasSettingsSchema,
    items: z.array(layoutItemSchema).max(80)
  })
  .strict();

export type SurfaceLayout = z.infer<typeof surfaceLayoutSchema>;

export const layoutDocumentSchema = z
  .object({
    version: z.literal(2),
    compact: surfaceLayoutSchema,
    expanded: surfaceLayoutSchema
  })
  .strict();

export type LayoutDocument = z.infer<typeof layoutDocumentSchema>;

const legacyCanvasSchema = z
  .object({
    width: z.number(),
    height: z.number(),
    padding: z.number(),
    gap: z.number(),
    radius: z.number(),
    columns: z.number().int().min(1),
    rows: z.number().int().min(1),
    opacity: z.number(),
    blur: z.number()
  })
  .strict();

const legacySurfaceSchema = z
  .object({
    canvas: legacyCanvasSchema,
    items: z.array(
      z
        .object({
          instanceId: z.string(),
          widgetId: z.string(),
          rect: z
            .object({
              x: z.number().int(),
              y: z.number().int(),
              w: z.number().int(),
              h: z.number().int()
            })
            .strict(),
          visible: z.boolean(),
          locked: z.boolean(),
          zIndex: z.number().int(),
          props: z.record(z.string(), z.unknown()),
          typography: z.record(z.string(), typographyStyleSchema).default({})
        })
        .strict()
    )
  })
  .strict();

const legacyLayoutDocumentSchema = z
  .object({
    version: z.literal(1),
    compact: legacySurfaceSchema,
    expanded: legacySurfaceSchema
  })
  .strict();

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function clampRect(rect: GridRect, canvas: CanvasSettings): GridRect {
  const w = clamp(Math.round(rect.w), 1, canvas.width);
  const h = clamp(Math.round(rect.h), 1, canvas.height);
  return {
    x: clamp(Math.round(rect.x), 0, Math.max(0, canvas.width - w)),
    y: clamp(Math.round(rect.y), 0, Math.max(0, canvas.height - h)),
    w,
    h
  };
}

export function rectsOverlap(left: GridRect, right: GridRect): boolean {
  return (
    left.x < right.x + right.w &&
    left.x + left.w > right.x &&
    left.y < right.y + right.h &&
    left.y + left.h > right.y
  );
}

function nearestFreeRect(
  occupied: LayoutItem[],
  width: number,
  height: number,
  canvas: CanvasSettings,
  preferredX: number,
  preferredY: number
): GridRect {
  let best: GridRect | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  const step = Math.max(1, canvas.gridSize);

  for (let y = 0; y <= canvas.height - height; y += step) {
    for (let x = 0; x <= canvas.width - width; x += step) {
      const candidate = { x, y, w: width, h: height };
      if (occupied.some((item) => rectsOverlap(candidate, item.rect))) continue;
      const distance = (x - preferredX) ** 2 + (y - preferredY) ** 2;
      if (distance < bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
    }
  }

  return best ?? clampRect({ x: preferredX, y: preferredY, w: width, h: height }, canvas);
}

export function sanitizeSurface(surface: SurfaceLayout): SurfaceLayout {
  const items = surface.items.filter((item) => item.widgetId !== "logic-assistant.companion" && item.widgetId !== "qq-tasks.inbox").map((item) => ({
    ...item,
    rect: clampRect(item.rect, surface.canvas)
  }));

  if (surface.canvas.allowOverlap) {
    return { ...surface, items };
  }

  const occupied: LayoutItem[] = [];
  const rects = new Map<string, GridRect>();
  const sorted = [...items].sort(
    (left, right) =>
      left.zIndex - right.zIndex ||
      left.rect.y - right.rect.y ||
      left.rect.x - right.rect.x
  );

  for (const item of sorted) {
    const rect = occupied.some((placed) => rectsOverlap(item.rect, placed.rect))
      ? nearestFreeRect(
          occupied,
          item.rect.w,
          item.rect.h,
          surface.canvas,
          item.rect.x,
          item.rect.y
        )
      : item.rect;
    rects.set(item.instanceId, rect);
    occupied.push({ ...item, rect });
  }

  return {
    ...surface,
    items: items.map((item) => ({
      ...item,
      rect: rects.get(item.instanceId) ?? clampRect(item.rect, surface.canvas)
    }))
  };
}

export function sanitizeLayoutDocument(layout: LayoutDocument): LayoutDocument {
  return {
    ...layout,
    compact: sanitizeSurface(layout.compact),
    expanded: sanitizeSurface(layout.expanded)
  };
}

function convertLegacySurface(surface: z.infer<typeof legacySurfaceSchema>): SurfaceLayout {
  const { canvas } = surface;
  const contentWidth = Math.max(1, canvas.width - canvas.padding * 2);
  const contentHeight = Math.max(1, canvas.height - canvas.padding * 2);
  const cellWidth = Math.max(
    1,
    (contentWidth - canvas.gap * (canvas.columns - 1)) / canvas.columns
  );
  const cellHeight = Math.max(
    1,
    (contentHeight - canvas.gap * (canvas.rows - 1)) / canvas.rows
  );
  const nextCanvas: CanvasSettings = {
    width: Math.round(canvas.width),
    height: Math.round(canvas.height),
    radius: canvas.radius,
    opacity: canvas.opacity,
    blur: canvas.blur,
    gridSize: 8,
    allowOverlap: false
  };

  return {
    canvas: nextCanvas,
    items: surface.items.map((item) => ({
      ...item,
      typography: item.typography,
      rect: clampRect(
        {
          x: Math.round(canvas.padding + item.rect.x * (cellWidth + canvas.gap)),
          y: Math.round(canvas.padding + item.rect.y * (cellHeight + canvas.gap)),
          w: Math.round(item.rect.w * cellWidth + Math.max(0, item.rect.w - 1) * canvas.gap),
          h: Math.round(item.rect.h * cellHeight + Math.max(0, item.rect.h - 1) * canvas.gap)
        },
        nextCanvas
      )
    }))
  };
}

export function migrateLayoutDocument(value: unknown): LayoutDocument {
  const current = layoutDocumentSchema.safeParse(value);
  if (current.success) return sanitizeLayoutDocument(current.data);

  const legacy = legacyLayoutDocumentSchema.safeParse(value);
  if (legacy.success) {
    return sanitizeLayoutDocument({
      version: 2,
      compact: convertLegacySurface(legacy.data.compact),
      expanded: convertLegacySurface(legacy.data.expanded)
    });
  }

  throw new Error("The saved layout is neither a valid v2 layout nor a migratable v1 layout.");
}

export function getSurface(layout: LayoutDocument, surface: SurfaceId): SurfaceLayout {
  return layout[surface];
}

export function updateSurface(
  layout: LayoutDocument,
  surface: SurfaceId,
  next: SurfaceLayout
): LayoutDocument {
  return {
    ...layout,
    [surface]: next
  };
}

export function findFreeRect(
  items: LayoutItem[],
  width: number,
  height: number,
  canvas: CanvasSettings
): GridRect | null {
  const step = Math.max(1, canvas.gridSize);
  const w = clamp(Math.round(width), 1, canvas.width);
  const h = clamp(Math.round(height), 1, canvas.height);

  for (let y = 0; y <= canvas.height - h; y += step) {
    for (let x = 0; x <= canvas.width - w; x += step) {
      const candidate = { x, y, w, h };
      if (!items.some((item) => rectsOverlap(candidate, item.rect))) {
        return candidate;
      }
    }
  }

  return null;
}

export function contentWidth(items: LayoutItem[]): number {
  return items.reduce((maximum, item) => Math.max(maximum, item.rect.x + item.rect.w), 0);
}

export function contentHeight(items: LayoutItem[]): number {
  return items.reduce((maximum, item) => Math.max(maximum, item.rect.y + item.rect.h), 0);
}

export function parseLayout(value: unknown): LayoutDocument {
  return migrateLayoutDocument(value);
}

export function cloneLayout(layout: LayoutDocument): LayoutDocument {
  return structuredClone(layout);
}
