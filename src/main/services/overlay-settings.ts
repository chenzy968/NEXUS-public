import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { migrateOverlaySettings, overlaySettingsSchema, type OverlaySettings } from "../../shared/overlay";
import { writeJsonAtomic } from "./settings-store";

const file = () => join(app.getPath("userData"), "overlay-settings.json");
export async function loadOverlaySettings(): Promise<OverlaySettings> {
  try { return migrateOverlaySettings(JSON.parse(await readFile(file(), "utf8"))); }
  catch { return overlaySettingsSchema.parse({}); }
}
export async function storeOverlaySettings(settings: OverlaySettings): Promise<void> {
  await writeJsonAtomic(file(), overlaySettingsSchema.parse(settings));
}
