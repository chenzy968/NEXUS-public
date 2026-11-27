import { Capacitor, registerPlugin } from "@capacitor/core";

type HapticEvent = "output" | "grab" | "submit" | "saved";

const native = registerPlugin<{
  play(options: { event: HapticEvent }): Promise<void>;
}>("NexusHaptics");

export function haptic(event: HapticEvent) {
  if (Capacitor.getPlatform() !== "android" || document.hidden) return;
  void native.play({ event }).catch(() => undefined);
}
