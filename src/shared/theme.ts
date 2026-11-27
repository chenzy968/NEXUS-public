export const DEFAULT_THEME_COLOR = "#002FA7";
export interface HsvColor { h: number; s: number; v: number }
export function normalizeThemeColor(value: string): string | null {
  return /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toUpperCase() : null;
}
export function hexToHsv(hex: string): HsvColor {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  const h = delta === 0 ? 0 : max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { h: (h * 60 + 360) % 360, s: max === 0 ? 0 : delta / max, v: max };
}
export function hsvToHex({ h, s, v }: HsvColor): string {
  const hue = ((h % 360) + 360) % 360 / 60, chroma = v * s;
  const x = chroma * (1 - Math.abs(hue % 2 - 1));
  const rgb = hue < 1 ? [chroma, x, 0] : hue < 2 ? [x, chroma, 0] : hue < 3 ? [0, chroma, x] : hue < 4 ? [0, x, chroma] : hue < 5 ? [x, 0, chroma] : [chroma, 0, x];
  return `#${rgb.map(c => Math.round((c + v - chroma) * 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}
function luminance(rgb: number[]): number {
  const channels = rgb.map(c => c / 255 <= .04045 ? c / 255 / 12.92 : ((c / 255 + .055) / 1.055) ** 2.4);
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}
export function themeTokens(value: string): Record<string, string> {
  const color = normalizeThemeColor(value) ?? DEFAULT_THEME_COLOR;
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  let text = [...rgb];
  while ((1.05 / (luminance(text) + .05)) < 4.5) text = text.map(c => Math.floor(c * .9));
  return {
    "--accent": color,
    "--accent-rgb": rgb.join(", "),
    "--accent-text": `rgb(${text.join(", ")})`,
    "--accent-strong": `rgb(${rgb.map(c => Math.round(c * .8)).join(", ")})`,
    "--accent-soft": `rgba(${rgb.join(", ")}, .06)`,
    "--accent-contrast": luminance(rgb) > .179 ? "#111111" : "#FFFFFF"
  };
}
