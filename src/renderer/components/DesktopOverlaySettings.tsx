import { useDesktopOverlay } from "../lib/useDesktopOverlay";
import { assistantOverlayThemeLabels, assistantOverlayThemeSchema, overlayModeSchema, type OverlayPatch } from "../../shared/overlay";
import type { LayoutTarget } from "../../shared/layout";
import { ChevronRight } from "lucide-react";

export function DesktopOverlaySettings({ onTry, onEdit }: { onTry(): void; onEdit(target: LayoutTarget): void }) {
  const { snapshot, update, busy, error } = useDesktopOverlay();
  const settings = snapshot?.settings;
  const save = (patch: OverlayPatch) => void update(patch);
  return <>
    <button type="button" className="app-settings-profile" onClick={() => onEdit("island")}>
      <span>编辑胶囊布局</span><ChevronRight size={16} />
    </button>
    {snapshot && settings ? <div className="desktop-overlay-settings">
    <label className="app-settings-row">显示形式<select aria-label="桌面助手形式" value={settings.mode}
      onChange={event => save({mode:overlayModeSchema.parse(event.target.value)})}>
      <option value="island">顶部胶囊</option><option value="assistant">圆环状态岛</option>
    </select></label>
    {settings.mode === "assistant" && <label className="app-settings-row">
      状态岛配色
      <select aria-label="状态岛配色" value={settings.assistantTheme}
        onChange={event => save({ assistantTheme: assistantOverlayThemeSchema.parse(event.target.value) })}>
        {assistantOverlayThemeSchema.options.map(theme => <option key={theme} value={theme}>{assistantOverlayThemeLabels[theme]}</option>)}
      </select>
    </label>}
      <label className="app-settings-row">屏幕<select aria-label="桌面助手屏幕" value={snapshot.displays.some(display => display.id === settings.displayId) ? String(settings.displayId) : "primary"} onChange={event => save({displayId:event.target.value === "primary" ? null : Number(event.target.value)})}><option value="primary">主屏幕</option>{snapshot.displays.map(display => <option key={display.id} value={display.id}>{display.label}</option>)}</select></label>
    {error ? <p role="alert">{error}</p> : null}
    <button type="button" className="desktop-overlay-try" disabled={busy} onClick={onTry}>显示到桌面</button>
    </div> : <p className="desktop-overlay-hint">{error || "正在读取…"}</p>}
  </>;
}
