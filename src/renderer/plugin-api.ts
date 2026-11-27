import type { ComponentType } from "react";
import type { LucideIcon } from "lucide-react";
import type { LayoutTarget, SurfaceId, TypographyStyle } from "../shared/layout";

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  builtin: boolean;
}

export interface WidgetSurfaceSpec {
  defaultW: number;
  defaultH: number;
  minW: number;
  minH: number;
  maxW?: number;
  maxH?: number;
}

export interface WidgetViewProps {
  surface: SurfaceId;
  editing: boolean;
  overlayTarget?: LayoutTarget;
  props: Record<string, unknown>;
  typography: Record<string, TypographyStyle>;
}

export interface TypographySlotSpec {
  id: string;
  label: string;
  defaultFontSize: number;
  defaultFontWeight: number;
  defaultFontFamily?: string;
}

export interface WidgetDefinition {
  id: string;
  pluginId: string;
  name: string;
  description: string;
  icon: LucideIcon;
  targets?: LayoutTarget[];
  surfaces: Partial<Record<SurfaceId, WidgetSurfaceSpec>>;
  typographySlots?: Partial<Record<SurfaceId, TypographySlotSpec[]>>;
  render: ComponentType<WidgetViewProps>;
  settings?: ComponentType<{surface:SurfaceId;props:Record<string,unknown>;onChange(props:Record<string,unknown>):void}>;
}

export interface NexusPlugin {
  manifest: PluginManifest;
  widgets?: WidgetDefinition[];
}

export function supportsSurface(widget: WidgetDefinition, surface: SurfaceId): boolean {
  return Boolean(widget.surfaces[surface]);
}

export function getSurfaceSpec(
  widget: WidgetDefinition,
  surface: SurfaceId
): WidgetSurfaceSpec | null {
  return widget.surfaces[surface] ?? null;
}
