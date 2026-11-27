import { normalizeThemeColor } from "./theme.ts";

export const DEFAULT_COURSE_OPACITY = 10;
export const COURSE_COLORS = [
  { name: "蓝色", color: "#3560C2" }, { name: "青色", color: "#19847B" },
  { name: "紫色", color: "#7353B3" }, { name: "橙色", color: "#B87524" },
  { name: "玫红", color: "#AF5074" }, { name: "绿色", color: "#3E8051" },
  { name: "靛蓝", color: "#5261A8" }, { name: "赭色", color: "#986938" },
  { name: "湖蓝", color: "#287F9D" }, { name: "灰紫", color: "#8163A1" }
];

export function colorLightness(color: string): number {
  const channels = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255);
  return Math.round((Math.max(...channels) + Math.min(...channels)) * 50);
}

/** Changes HSL lightness while retaining the selected hue and saturation. */
export function withColorLightness(color: string, lightness: number): string {
  const channels = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255);
  const high = Math.max(...channels), low = Math.min(...channels), delta = high - low;
  const previous = (high + low) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * previous - 1));
  const hue = delta === 0 ? 0 : high === channels[0] ? ((channels[1] - channels[2]) / delta + 6) % 6 : high === channels[1] ? (channels[2] - channels[0]) / delta + 2 : (channels[0] - channels[1]) / delta + 4;
  const next = Math.max(0, Math.min(100, lightness)) / 100;
  const chroma = (1 - Math.abs(2 * next - 1)) * saturation;
  const x = chroma * (1 - Math.abs(hue % 2 - 1));
  const rgb = hue < 1 ? [chroma, x, 0] : hue < 2 ? [x, chroma, 0] : hue < 3 ? [0, chroma, x] : hue < 4 ? [0, x, chroma] : hue < 5 ? [x, 0, chroma] : [chroma, 0, x];
  return `#${rgb.map(value => Math.round((value + next - chroma / 2) * 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

export function courseAppearance(color: string | undefined, opacity = DEFAULT_COURSE_OPACITY): { background: string; edge: string; ink: string } | null {
  const valid = color && normalizeThemeColor(color);
  if (!valid) return null;
  const rgb = [1, 3, 5].map(index => parseInt(valid.slice(index, index + 2), 16));
  const alpha = Math.max(0, Math.min(100, opacity)) / 100;
  const composite = rgb.map(channel => (channel * alpha + 255 * (1 - alpha)) / 255);
  const linear = composite.map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  const luminance = linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
  return {
    background: `rgba(${rgb.join(", ")}, ${alpha})`,
    edge: `rgba(${rgb.join(", ")}, ${Math.max(.55, alpha)})`,
    ink: luminance > .3 ? "#222222" : luminance > .179 ? "#000000" : "#FFFFFF"
  };
}
