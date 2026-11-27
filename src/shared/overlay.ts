import { z } from "zod";

export const overlayModeSchema = z.enum(["island", "assistant"]);
export const assistantOverlayThemeSchema = z.enum(["white", "black", "black-circle"]);
export const assistantOverlayThemeLabels: Record<z.infer<typeof assistantOverlayThemeSchema>, string> = {
  white: "白底",
  black: "黑底",
  "black-circle": "黑底白圆",
};
export const overlaySettingsSchema = z.object({
  version: z.literal(1).default(1),
  mode: overlayModeSchema.default("island"),
  displayId: z.number().int().nullable().default(null),
  assistantTheme: assistantOverlayThemeSchema.default("black"),
  assistantPosition: z.number().min(0).max(1).default(0.5),
}).strict();
export const overlayPatchSchema = overlaySettingsSchema.omit({ version: true }).partial().strict();
export type OverlaySettings = z.infer<typeof overlaySettingsSchema>;
export type OverlayPatch = z.infer<typeof overlayPatchSchema>;

export function migrateOverlaySettings(input: unknown): OverlaySettings {
  if (!input || typeof input !== "object") return overlaySettingsSchema.parse({});
  const value = input as Record<string, unknown>;
  return overlaySettingsSchema.parse({
    version: value.version,
    mode: value.mode === "taskbar" ? "island" : value.mode,
    displayId: value.displayId,
    assistantTheme: value.assistantTheme,
    assistantPosition: value.assistantPosition,
  });
}

export interface OverlayRect { x: number; y: number; width: number; height: number }
export interface OverlayDisplay { id: number; label: string; primary: boolean; bounds: OverlayRect; workArea: OverlayRect }
export const assistantTabSize = { width: 230, height: 39 };
export const assistantPanelSize = { width: 360, height: 270 };

export const overlayPresentationSchema = z.object({
  target: overlayModeSchema.optional(),
  view: z.enum(["compact", "expanded"]),
  compact: z.object({ width: z.number().int().min(200).max(1400), height: z.number().int().min(28).max(900) }).strict(),
  expanded: z.object({ width: z.number().int().min(200).max(1400), height: z.number().int().min(32).max(900) }).strict(),
}).strict();
export type OverlayPresentation = z.infer<typeof overlayPresentationSchema>;
export interface OverlayFrame {
  mode: OverlaySettings["mode"];
  bounds: OverlayRect;
  bar: OverlayRect;
  barScale: number;
  popup: OverlayRect | null;
  popupScale: number;
}
export type OverlayAssistantActivity = "idle" | "working" | "reply" | "approval";
export interface OverlaySnapshot {
  settings: OverlaySettings;
  displays: OverlayDisplay[];
  frame: OverlayFrame;
  assistantActivity: OverlayAssistantActivity;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(min, max), Math.max(min, value));
const right = (rect: OverlayRect) => rect.x + rect.width;
const bottom = (rect: OverlayRect) => rect.y + rect.height;

export function overlayDisplay(settings: OverlaySettings, displays: OverlayDisplay[]): OverlayDisplay {
  const display = displays.find(item => item.id === settings.displayId) ?? displays.find(item => item.primary) ?? displays[0];
  if (!display) throw new Error("No display is available");
  return display;
}

function assistantTravel(area: OverlayRect, width: number) {
  const slack = Math.max(0, area.width - width);
  const margin = Math.min(8, slack / 2);
  return { start: area.x + margin, distance: slack - 2 * margin };
}

export function assistantPositionAt(area: OverlayRect, width: number, x: number) {
  const { start, distance } = assistantTravel(area, width);
  return distance ? clamp((x - start) / distance, 0, 1) : 0.5;
}

function rounded(rect: OverlayRect): OverlayRect {
  return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) };
}

function windowFrame(mode: OverlaySettings["mode"], display: OverlayRect, bar: OverlayRect, barScale: number, popup: OverlayRect | null, popupScale: number): OverlayFrame {
  const left = Math.min(bar.x, popup?.x ?? bar.x), top = Math.min(bar.y, popup?.y ?? bar.y);
  const width = Math.min(display.width, Math.max(right(bar), popup ? right(popup) : right(bar)) - left + 40);
  const height = Math.min(display.height, Math.max(bottom(bar), popup ? bottom(popup) : bottom(bar)) - top + 40);
  const bounds = rounded({
    x: clamp(left - 20, display.x, right(display) - width),
    y: clamp(top - 20, display.y, bottom(display) - height),
    width, height,
  });
  const local = (rect: OverlayRect) => rounded({ ...rect, x: rect.x - bounds.x, y: rect.y - bounds.y });
  return { mode, bounds, bar: local(bar), barScale, popup: popup ? local(popup) : null, popupScale };
}

export function overlayFrame(settings: OverlaySettings, displays: OverlayDisplay[], presentation: OverlayPresentation): OverlayFrame {
  const { bounds, workArea } = overlayDisplay(settings, displays);
  const assistant = settings.mode === "assistant";
  const size = assistant ? assistantTabSize : presentation.view === "expanded" ? presentation.expanded : presentation.compact;
  const availableHeight = Math.max(32, workArea.height - 48);
  const scale = Math.min(1, Math.max(24, workArea.width - 40) / size.width, availableHeight / size.height);
  const centered = (width: number) => workArea.x + (workArea.width - width) / 2;
  const barWidth = size.width * scale;
  const travel = assistantTravel(workArea, barWidth);
  const bar = {
    x: assistant ? travel.start + settings.assistantPosition * travel.distance : centered(barWidth),
    y: assistant ? bounds.y : workArea.y + 28,
    width: barWidth, height: size.height * scale,
  };
  let popup: OverlayRect | null = null;
  let popupScale = 1;
  if (assistant) {
    // Keep the transparent window at its panel size while the status island is collapsed.
    popupScale = Math.min(1, Math.max(24, workArea.width - 40) / assistantPanelSize.width, Math.max(32, bottom(workArea) - bottom(bar) - 30) / assistantPanelSize.height);
    const width = assistantPanelSize.width * popupScale;
    const x = clamp(bar.x + (bar.width - width) / 2, workArea.x, right(workArea) - width);
    popup = { x, y: bottom(bar) + 8, width, height: assistantPanelSize.height * popupScale };
  }
  return windowFrame(settings.mode, bounds, bar, scale, popup, popupScale);
}
