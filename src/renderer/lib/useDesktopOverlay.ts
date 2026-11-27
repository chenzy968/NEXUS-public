import { useEffect, useState } from "react";
import type { OverlayPatch, OverlaySnapshot } from "../../shared/overlay";

export function useDesktopOverlay() {
  const [snapshot, setSnapshot] = useState<OverlaySnapshot | null>(null);
  const [pending, setPending] = useState(0), [error, setError] = useState("");
  useEffect(() => {
    let alive = true, events = 0;
    const stop = window.nexus?.overlay.onState(state => { events++; if (alive) setSnapshot(state); });
    void window.nexus?.overlay.snapshot().then(state => { if (alive && events === 0) setSnapshot(state); }).catch(() => { if (alive) setError("无法读取桌面助手设置。"); });
    return () => { alive = false; stop?.(); };
  }, []);
  async function update(patch: OverlayPatch) {
    setPending(value => value + 1); setError("");
    try { const next = await window.nexus!.overlay.saveSettings(patch); setSnapshot(next); return next; }
    catch { setError("设置未保存，请重试。"); return null; }
    finally { setPending(value => value - 1); }
  }
  return { snapshot, update, busy: pending > 0, error };
}
