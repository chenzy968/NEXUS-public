import type { LayoutTarget, SurfaceId } from "../../shared/layout";
import type { ForgePlugin } from "../../shared/forge";
import type { NexusPlugin, WidgetDefinition } from "../plugin-api";
import { aiPlugin } from "./ai";
import { apiManagerPlugin } from "./api-manager";
import { corePlugin } from "./core";
import { forgePlugin } from "./forge";
import { focusPlugin } from "./focus";
import { hardwarePlugin } from "./hardware";
import { forgeWidgetDefinitions } from "./forge/runtime";
import { islandPlugin } from "./island";
import { notesPlugin } from "./notes";
import { storePlugin } from "./store";
import { studioPlugin } from "./studio";
import { timetablePlugin } from "./timetable";

export const plugins: NexusPlugin[] = [
  corePlugin,
  islandPlugin,
  hardwarePlugin,
  timetablePlugin,
  notesPlugin,
  aiPlugin,
  apiManagerPlugin,
  forgePlugin,
  focusPlugin,
  studioPlugin,
  storePlugin
];

export const widgets: WidgetDefinition[] = plugins.flatMap((plugin) => plugin.widgets ?? []);

export const widgetById = new Map(widgets.map((widget) => [widget.id, widget]));

export function widgetsForSurface(surface: SurfaceId): WidgetDefinition[] {
  return widgets.filter((widget) => Boolean(widget.surfaces[surface]));
}

export function pluginsForRuntime(forgePlugins: ForgePlugin[]): NexusPlugin[] {
  return [
    ...plugins,
    ...forgePlugins.map((plugin) => ({
      manifest: {
        id: plugin.id,
        name: plugin.name,
        version: plugin.version,
        description: plugin.description,
        builtin: false
      },
      widgets: forgeWidgetDefinitions(plugin)
    }))
  ];
}

export function widgetsForRuntime(
  runtimePlugins: NexusPlugin[],
  surface?: SurfaceId,
  target?: LayoutTarget
): WidgetDefinition[] {
  const definitions = runtimePlugins.flatMap((plugin) => plugin.widgets ?? []).filter(widget=>!target||!widget.targets||widget.targets.includes(target));
  return surface
    ? definitions.filter((widget) => Boolean(widget.surfaces[surface]))
    : definitions;
}
