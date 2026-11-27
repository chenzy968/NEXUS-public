import type { CanvasSettings } from "./layout";

export function islandAppearance(canvas: CanvasSettings) {
  const color = canvas.backgroundColor ?? "#f5f5f5";
  const rgb = [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16));
  const dark = canvas.backgroundMode !== "transparent" && canvas.opacity > 0.35 &&
    rgb.reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0) < 145;
  const ink = canvas.textColor ?? (dark ? "#f5f5f5" : "#242424");
  return { rgb: rgb.join(", "), ink, dark, mode: canvas.backgroundMode ?? "glass" };
}
