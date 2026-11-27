import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Palette, X } from "lucide-react";
import { DEFAULT_THEME_COLOR, hexToHsv, hsvToHex, normalizeThemeColor, themeTokens, type HsvColor } from "../../shared/theme";

const STORAGE_KEY = "nexus.theme.v1";
const AppearanceReadyContext = createContext(true);
export function useAppearanceReady() { return useContext(AppearanceReadyContext); }
export function hasConfiguredTheme() { return Boolean(savedColor()); }
function savedColor(): string | null {
  try { return normalizeThemeColor(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")?.color ?? ""); }
  catch { return null; }
}
function applyColor(color: string) { for (const [name, value] of Object.entries(themeTokens(color))) document.documentElement.style.setProperty(name, value); }
export function initializeTheme() { applyColor(savedColor() ?? DEFAULT_THEME_COLOR); }
const ThemeContext = createContext<(() => void) | null>(null);
export function ThemeButton() {
  const open = useContext(ThemeContext);
  return <button className="theme-button" type="button" aria-label="主题色" title="主题色" onClick={() => open?.()}><Palette size={16} /><span className="theme-button-dot" /></button>;
}
export function ThemeProvider({ children, overlay }: { children: ReactNode; overlay: boolean }) {
  const [color, setColor] = useState(savedColor);
  const [open, setOpen] = useState(() => !overlay && !savedColor());
  const [draft, setDraft] = useState<HsvColor>(() => hexToHsv(color ?? DEFAULT_THEME_COLOR));
  const [hexText, setHexText] = useState(color ?? DEFAULT_THEME_COLOR);
  const dialog = useRef<HTMLDialogElement>(null);
  const plane = useRef<HTMLDivElement>(null);
  const currentHex = hsvToHex(draft);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (overlay && !savedColor()) void window.nexus?.appearance.requestSetup();
  }, [overlay]);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      const next = savedColor(); setColor(next); applyColor(next ?? DEFAULT_THEME_COLOR);
      if (next) setOpen(false);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  useEffect(() => {
    if (open) { dialog.current?.showModal(); }
    else dialog.current?.close();
    return () => cleanup.current?.();
  }, [open]);
  useEffect(() => { if (open) { applyColor(currentHex); setHexText(currentHex); } }, [currentHex, open]);
  function show() { setDraft(hexToHsv(color ?? DEFAULT_THEME_COLOR)); setOpen(true); }
  function cancel() { if (!color) return; applyColor(color); setOpen(false); }
  function choose(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault(); event.currentTarget.focus();
    const update = (clientX: number, clientY: number) => {
      const bounds = plane.current?.getBoundingClientRect(); if (!bounds) return;
      setDraft(previous => ({ ...previous, s: Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width)), v: 1 - Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height)) }));
    };
    update(event.clientX, event.clientY);
    const move = (e: PointerEvent) => update(e.clientX, e.clientY);
    const finish = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", finish); window.removeEventListener("pointercancel", finish); cleanup.current = null; };
    cleanup.current?.(); cleanup.current = finish;
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", finish, { once: true }); window.addEventListener("pointercancel", finish, { once: true });
  }
  function save() {
    const valid = normalizeThemeColor(hexText); if (!valid) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ color: valid }));
    setColor(valid); applyColor(valid); setOpen(false);
  }
  return <ThemeContext.Provider value={show}><AppearanceReadyContext.Provider value={Boolean(color) && !open}>{children}{!overlay ? <dialog className="theme-dialog" ref={dialog} aria-labelledby="theme-title" onCancel={event => { event.preventDefault(); cancel(); }}>
    <header><div><h2 id="theme-title">主题色</h2></div>{color ? <button type="button" className="icon-button" aria-label="关闭主题设置" onClick={cancel}><X size={16} /></button> : null}</header>
    <div ref={plane} className="theme-spectrum" tabIndex={0} role="group" aria-label="颜色光谱，方向键调整饱和度与亮度" style={{ "--picker-hue": `hsl(${draft.h}, 100%, 50%)` } as CSSProperties} onPointerDown={choose} onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault(); const amount = event.shiftKey ? .1 : .01;
      setDraft(previous => ({ ...previous, s: Math.max(0, Math.min(1, previous.s + (event.key === "ArrowLeft" ? -amount : event.key === "ArrowRight" ? amount : 0))), v: Math.max(0, Math.min(1, previous.v + (event.key === "ArrowDown" ? -amount : event.key === "ArrowUp" ? amount : 0))) }));
    }}><span style={{ left: `${draft.s * 100}%`, top: `${(1 - draft.v) * 100}%`, background: currentHex }} /></div>
    <input className="theme-hue" aria-label="色相" type="range" min={0} max={359} value={draft.h} onChange={event => setDraft({ ...draft, h: Number(event.target.value) })} />
    <div className="theme-color-row"><label><span>色值</span><input aria-label="主题色色值" value={hexText} maxLength={7} spellCheck={false} onChange={event => { const value = event.target.value.toUpperCase(); setHexText(value); const valid = normalizeThemeColor(value); if (valid) setDraft(hexToHsv(valid)); }} /></label><button type="button" className="theme-reset" onClick={() => setDraft(hexToHsv(DEFAULT_THEME_COLOR))}><i />克莱因蓝</button></div>
    <footer>{color ? <button type="button" className="plugin-secondary-button" onClick={cancel}>取消</button> : null}<button type="button" className="plugin-primary-button" disabled={!normalizeThemeColor(hexText)} onClick={save}>{color ? "保存" : "开始使用"}</button></footer>
  </dialog> : null}</AppearanceReadyContext.Provider></ThemeContext.Provider>;
}
