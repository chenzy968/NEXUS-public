import { BrowserWindow, screen } from "electron";
import { assistantPositionAt, assistantTabSize, overlayDisplay, overlayFrame, overlayPatchSchema, overlayPresentationSchema, type OverlayAssistantActivity, type OverlayDisplay, type OverlayFrame, type OverlayPresentation, type OverlaySettings, type OverlaySnapshot } from "../../shared/overlay";
import type { AiChatResult } from "../../shared/domain";
import { storeOverlaySettings } from "./overlay-settings";

export class DesktopOverlay {
  private presentation: OverlayPresentation = { view: "compact", compact: { width: 560, height: 38 }, expanded: { width: 720, height: 380 } };
  private frame: OverlayFrame | null = null;
  private wanted = false;
  private ready = false;
  private lastPublished = "";
  private assistantDragPosition: number | undefined;
  private saves: Promise<unknown> = Promise.resolve();
  private restoreTimer: ReturnType<typeof setTimeout> | undefined;
  private stacking = "";
  private activeAssistantTasks = 0;
  private assistantResult: OverlayAssistantActivity = "idle";
  private assistantResultTimer: ReturnType<typeof setTimeout> | undefined;
  constructor(public settings: OverlaySettings, private window: () => BrowserWindow | null, private onSettings: () => void) {}

  private displays(): OverlayDisplay[] {
    const primary = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((display, index) => ({ id: display.id, label: display.label || `显示器 ${index + 1}`, primary: display.id === primary, bounds: display.bounds, workArea: display.workArea }));
  }
  snapshot(displays = this.displays()): OverlaySnapshot {
    return {
      settings: this.settings,
      displays,
      frame: this.frame ?? overlayFrame(this.settings, displays, this.presentation),
      assistantActivity: this.activeAssistantTasks ? "working" : this.assistantResult,
    };
  }
  bind() {
    this.ready = false;
    this.lastPublished = "";
    this.assistantDragPosition = undefined;
    this.reposition();
  }
  present(value: unknown): OverlaySnapshot {
    const presentation=overlayPresentationSchema.parse(value);
    if(presentation.target&&presentation.target!==this.settings.mode)return this.snapshot();
    this.presentation=presentation;this.ready=true;this.reposition();this.window()?.webContents.invalidate();return this.snapshot();
  }
  show() { this.wanted = true; this.reposition(); this.window()?.moveTop(); }
  isRequested() { return this.wanted; }
  hide() {
    this.wanted = false;
    this.assistantDragPosition = undefined;
    clearTimeout(this.restoreTimer);
    this.window()?.hide();
  }
  restoreAfterEditor() {
    this.wanted = true;
    // A compact renderer already has the right viewport. Hiding it until an
    // unchanged surface acknowledges collapse can strand the island offscreen.
    if (this.presentation.view !== "compact") this.ready = false;
    this.window()?.webContents.send("overlay:collapse");
    this.reposition(); this.window()?.moveTop();
    clearTimeout(this.restoreTimer);
    this.restoreTimer=setTimeout(()=>{if(this.wanted){this.reposition();this.window()?.moveTop();}},120);
  }
  moveAssistant(left: number, commit: boolean) {
    if (this.settings.mode !== "assistant" || !this.frame || !this.ready || !this.wanted) return;
    const displays = this.displays();
    const { workArea } = overlayDisplay(this.settings, displays);
    const position = assistantPositionAt(workArea, assistantTabSize.width * this.frame.barScale, left);
    if (position !== (this.assistantDragPosition ?? this.settings.assistantPosition)) {
      this.assistantDragPosition = position;
      this.reposition(true, displays);
    }
    if (commit) {
      void this.save({ assistantPosition: position }).catch(error => {
        console.warn("Unable to save status island position", error);
      }).finally(() => {
        if (this.assistantDragPosition !== position) return;
        this.assistantDragPosition = undefined;
        if (this.settings.assistantPosition !== position) this.reposition();
      });
    }
  }
  reposition(preview = false, displays = this.displays()) {
    const settings = this.assistantDragPosition === undefined
      ? this.settings : { ...this.settings, assistantPosition: this.assistantDragPosition };
    this.frame = overlayFrame(settings, displays, this.presentation);
    const window = this.window();
    if (window && !window.isDestroyed()) {
      const target = this.frame.bounds, current = window.getBounds();
      // Win32 rounds physical pixels at fractional display scaling. Use the actual
      // client origin for child anchors and avoid repeatedly requesting a 1-DIP move.
      if ((["x", "y", "width", "height"] as const).some(key => Math.abs(current[key] - target[key]) > 1)) window.setBounds(target, false);
      const actual = window.getBounds(), dx = target.x - actual.x, dy = target.y - actual.y;
      this.frame = { ...this.frame, bounds: actual, bar: { ...this.frame.bar, x: this.frame.bar.x + dx, y: this.frame.bar.y + dy }, popup: this.frame.popup ? { ...this.frame.popup, x: this.frame.popup.x + dx, y: this.frame.popup.y + dy } : null };
      const stacking = `${window.id}:${this.settings.mode}`;
      if (this.stacking !== stacking) {
        window.setAlwaysOnTop(true, "floating");
        this.stacking = stacking;
      }
      if (this.ready && this.wanted) { if (!window.isVisible()) window.showInactive(); }
      else if (window.isVisible()) window.hide();
    }
    if (preview && window && !window.isDestroyed()) window.webContents.send("overlay:state", this.snapshot(displays));
    else this.publish();
  }
  private publish() {
    const value = this.snapshot(), serialized = JSON.stringify(value);
    if (serialized !== this.lastPublished) {
      this.lastPublished = serialized;
      for (const candidate of BrowserWindow.getAllWindows()) if (!candidate.webContents.isDestroyed()) candidate.webContents.send("overlay:state", value);
    }
  }
  async trackAssistant(operation: () => Promise<AiChatResult>) {
    this.activeAssistantTasks++;
    this.publish();
    try {
      const result = await operation();
      if (result.ok && (result.text || result.proposalId)) {
        this.assistantResult = result.proposalId ? "approval" : "reply";
        clearTimeout(this.assistantResultTimer);
        this.assistantResultTimer = setTimeout(() => {
          this.assistantResult = "idle";
          this.publish();
        }, 25_000);
      }
      return result;
    } finally {
      this.activeAssistantTasks--;
      this.publish();
    }
  }
  save(input: unknown): Promise<OverlaySnapshot> {
    const patch = overlayPatchSchema.parse(input);
    const operation = this.saves.then(async () => {
      const previous = this.settings;
      const next = { ...previous, ...patch };
      if (JSON.stringify(previous) === JSON.stringify(next)) return this.snapshot();
      await storeOverlaySettings(next);
      this.settings = next;
      if (next.mode !== previous.mode || next.displayId !== previous.displayId) this.assistantDragPosition = undefined;
      if (next.mode !== previous.mode) {
        this.ready = false;
        this.presentation = { ...this.presentation, target: next.mode, view: "compact" };
        this.window()?.setIgnoreMouseEvents(true, { forward: true });
      }
      this.reposition(); this.onSettings();
      return this.snapshot();
    });
    this.saves = operation.catch(() => undefined);
    return operation;
  }
  stop() {
    clearTimeout(this.restoreTimer);
    clearTimeout(this.assistantResultTimer);
  }
}
