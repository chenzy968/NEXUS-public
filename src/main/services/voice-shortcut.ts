import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app, globalShortcut } from "electron";
import { voiceShortcutInputSchema, type VoiceShortcutInput, type VoiceShortcutState } from "../../shared/voice-shortcut";
import { writeJsonAtomic } from "./settings-store";

const path = () => join(app.getPath("userData"), "voice-shortcut.json");
let settings: VoiceShortcutInput | null = null;
let activeAccelerator: string | null = null;
let onPress: (() => void) | undefined;
let initializing: Promise<void> | undefined;
let writes = Promise.resolve();
let capturing = false;

function register(accelerator: string): boolean {
  if (!onPress || capturing) return false;
  try {
    return globalShortcut.register(accelerator, () => onPress?.());
  } catch {
    return false;
  }
}

export function initializeVoiceShortcut(activate: () => void): void {
  onPress = activate;
  initializing = (async () => {
    try {
      settings = voiceShortcutInputSchema.parse(JSON.parse(await readFile(path(), "utf8")));
      const accelerator = settings.accelerator;
      if (accelerator && register(accelerator)) activeAccelerator = accelerator;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Unable to read voice shortcut", error);
    }
  })();
}

export async function getVoiceShortcut(): Promise<VoiceShortcutState> {
  await initializing;
  return {
    accelerator: settings?.accelerator ?? null,
    autoSend: settings?.autoSend ?? false,
    ...(settings?.deviceId && { deviceId: settings.deviceId }),
    configured: settings !== null,
    registered: !!activeAccelerator && globalShortcut.isRegistered(activeAccelerator),
  };
}

export function setVoiceShortcutCapture(active: boolean): Promise<void> {
  const job = writes.then(async () => {
    await initializing;
    if (capturing === active) return;
    capturing = active;
    if (active) {
      if (activeAccelerator) globalShortcut.unregister(activeAccelerator);
      activeAccelerator = null;
    } else if (settings?.accelerator && register(settings.accelerator)) {
      activeAccelerator = settings.accelerator;
    }
  });
  writes = job.catch(() => undefined);
  return job;
}

export function saveVoiceShortcut(input: unknown): Promise<VoiceShortcutState> {
  const next = voiceShortcutInputSchema.parse(input);
  const job = writes.then(async () => {
    await initializing;
    const previous = activeAccelerator;
    const candidate = next.accelerator;
    const needsRegistration = candidate !== null && candidate !== previous;
    if (needsRegistration && !register(candidate)) {
      throw new Error("这个快捷键已被占用，请换一个。");
    }
    try {
      await writeJsonAtomic(path(), next);
    } catch (error) {
      if (needsRegistration) globalShortcut.unregister(candidate);
      throw error;
    }
    if (previous && previous !== candidate) globalShortcut.unregister(previous);
    settings = next;
    activeAccelerator = candidate;
    return getVoiceShortcut();
  });
  writes = job.then(() => undefined, () => undefined);
  return job;
}

export function stopVoiceShortcut(): void {
  onPress = undefined;
  if (activeAccelerator) globalShortcut.unregister(activeAccelerator);
  activeAccelerator = null;
}
