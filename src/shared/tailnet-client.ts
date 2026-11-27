import type { PeerSettings } from "./replica.ts";
import {
  JsonLink,
  LinkEvents,
  tailnetEndpointSchema,
  type SyncPeer,
  type TailnetEndpoint,
} from "./sync-link.ts";
export interface NativeTailnet {
  reset(): Promise<void>;
  connect(value: { id: string; host: string; port: number }): Promise<void>;
  send(value: { id: string; line: string }): Promise<void>;
  close(value: { id: string }): Promise<void>;
  addListener(
    event: "socket",
    callback: (value: { id: string; state: string; line?: string }) => void,
  ): Promise<{ remove(): Promise<void> }>;
}
export async function createTailnetClient(
  settings: PeerSettings,
  native: NativeTailnet,
): Promise<SyncPeer> {
  // A webview reload leaves Android's plugin and its TCP sockets alive.
  await native.reset();
  class MobilePeer extends LinkEvents implements SyncPeer {
    open = true;
    destroyed = false;
    disconnected = false;
    links = new Map<string, JsonLink>();
    connect(peer: string, options?: { endpoint?: TailnetEndpoint }) {
      const endpoint = tailnetEndpointSchema.parse(options?.endpoint),
        id = crypto.randomUUID();
      const link = new JsonLink(
        settings.deviceId,
        peer,
        (line) => native.send({ id, line }),
        () => {
          this.links.delete(id);
          void native.close({ id }).catch(() => undefined);
        },
      );
      this.links.set(id, link);
      void native
        .connect({ id, ...endpoint })
        .then(() => {
          if (this.destroyed || link.closed) {
            void native.close({ id }).catch(() => undefined);
            return;
          }
          return link.start();
        })
        .catch(() => link.fail());
      return link;
    }
    reconnect() {}
    destroy() {
      this.destroyed = true;
      this.open = false;
      for (const link of this.links.values()) link.close();
      void listener.remove().catch(() => undefined);
    }
  }
  const peer = new MobilePeer();
  const listener = await native.addListener("socket", (value) => {
    const link = peer.links.get(value.id);
    if (!link) return;
    if (value.state === "data")
      try {
        link.accept(value.line ?? "");
      } catch {
        link.fail();
      }
    else if (value.state === "closed") link.close();
    else if (value.state === "error") link.fail();
  });
  setTimeout(() => {
    if (!peer.destroyed) peer.emit("open");
  }, 0);
  return peer;
}
