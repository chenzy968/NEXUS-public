import { useState } from "react";
import { Check } from "lucide-react";
import { normalizeThemeColor } from "../../../shared/theme";
import { COURSE_COLORS, DEFAULT_COURSE_OPACITY, colorLightness, withColorLightness } from "../../../shared/timetable-appearance";
import { courseCardStyle } from "../../lib/courseAppearance";

export function AppearanceFields({ color, opacity, onColorChange, onOpacityChange, title, detail, label = "课程颜色" }: {
  color: string; opacity: number; onColorChange(value: string): void; onOpacityChange(value: number): void;
  title: string; detail: string; label?: string;
}) {
  const [basis, setBasis] = useState(normalizeThemeColor(color) ?? "#777777");
  const validColor = normalizeThemeColor(color);
  function choose(value: string) { onColorChange(value); if (normalizeThemeColor(value)) setBasis(value); }
  return <>
    <div className="course-editor-colors"><span>{label}</span><div className="course-color-swatches" role="group" aria-label="预设颜色">{COURSE_COLORS.map(preset => <button type="button" key={preset.color} title={preset.name} aria-label={preset.name} aria-pressed={validColor === preset.color} style={{ backgroundColor: preset.color }} onClick={() => choose(preset.color)}>{validColor === preset.color ? <Check size={12} /> : null}</button>)}</div></div>
    <div className="course-color-custom"><label><span>自定义</span><input type="color" aria-label={`自定义${label}`} value={validColor ?? basis} onChange={event => choose(event.target.value)} /></label><input aria-label={`${label}色值`} className="course-color-hex" value={color} maxLength={7} spellCheck={false} aria-invalid={!validColor} onChange={event => choose(event.target.value.toUpperCase())} /></div>
    <label className="course-color-slider"><span>深浅 <output>{colorLightness(validColor ?? basis)}%</output></span><input type="range" aria-label="颜色深浅" min={0} max={100} step={1} value={colorLightness(validColor ?? basis)} onChange={event => onColorChange(withColorLightness(basis, Number(event.target.value)))} /></label>
    <label className="course-color-slider"><span>底色不透明度 <output>{opacity}%</output></span><input type="range" aria-label="底色不透明度" min={0} max={100} step={1} value={opacity} onChange={event => onOpacityChange(Number(event.target.value))} /></label>
    <div className="course-color-preview" style={courseCardStyle(validColor ?? basis, opacity)}><strong>{title || "预览"}</strong><span>{detail || "预览"}</span></div>
    <button type="button" className="course-color-reset" onClick={() => onOpacityChange(DEFAULT_COURSE_OPACITY)}>恢复淡色</button>
  </>;
}
