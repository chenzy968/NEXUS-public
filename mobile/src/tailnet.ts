import { Capacitor, registerPlugin } from "@capacitor/core";
import type { PeerSettings } from "../../src/shared/replica";
import {
  createTailnetClient,
  type NativeTailnet,
} from "../../src/shared/tailnet-client";
const native = registerPlugin<NativeTailnet>("NexusSync");
export async function createMobileTailnet(settings: PeerSettings) {
  if (!Capacitor.isNativePlatform())
    throw Error("Tailscale 同步请使用 Android 安装版。");
  return createTailnetClient(settings, native);
}
