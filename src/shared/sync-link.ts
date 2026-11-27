import { z } from "zod";

export function isTailnetHost(host: string): boolean {
  const parts = host.split(".");
  return (
    parts.length === 4 &&
    parts.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && +p <= 255) &&
    +parts[0] === 100 &&
    +parts[1] >= 64 &&
    +parts[1] <= 127
  );
}
export const tailnetEndpointSchema = z
  .object({
    host: z
      .string()
      .refine(isTailnetHost, "请填写 Tailscale 的 100.x.x.x 地址"),
    port: z.number().int().min(1024).max(65535).default(42831),
  })
  .strict();
export type TailnetEndpoint = z.infer<typeof tailnetEndpointSchema>;
export interface SyncConnection {
  peer: string;
  open: boolean;
  transportLabel?: string;
  dataChannel?: RTCDataChannel;
  peerConnection?: RTCPeerConnection;
  on(event: string, callback: (...args: any[]) => void): unknown;
  send(value: unknown): void | Promise<void>;
  close(): void;
}
export interface SyncPeer {
  open: boolean;
  destroyed: boolean;
  disconnected: boolean;
  on(event: string, callback: (...args: any[]) => void): unknown;
  connect(
    id: string,
    options?: {
      endpoint?: TailnetEndpoint;
      reliable?: boolean;
      serialization?: string;
    },
  ): SyncConnection;
  reconnect(): void;
  destroy(): void;
}
export class LinkEvents {
  private listeners = new Map<string, ((...args: any[]) => void)[]>();
  on(event: string, callback: (...args: any[]) => void) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), callback]);
    return this;
  }
  emit(event: string, ...args: any[]) {
    for (const listener of this.listeners.get(event) ?? []) listener(...args);
  }
}
const helloSchema = z
  .object({ link: z.literal(1), deviceId: z.string().uuid() })
  .strict();
export const MAX_LINK_FRAME = 512000;
/** Only carries framed protocol messages; authentication and encryption live in PeerSync. */
export class JsonLink extends LinkEvents implements SyncConnection {
  open = false;
  closed = false;
  peer: string;
  transportLabel = "Tailscale · 加密连接";
  private localId: string;
  private write: (line: string) => void | Promise<void>;
  private disconnect: () => void;
  private incoming?: (link: JsonLink) => void;
  constructor(
    localId: string,
    remoteId: string | undefined,
    write: (line: string) => void | Promise<void>,
    disconnect: () => void,
    incoming?: (link: JsonLink) => void,
  ) {
    super();
    this.peer = remoteId ?? "";
    this.localId = localId;
    this.write = write;
    this.disconnect = disconnect;
    this.incoming = incoming;
  }
  async start() {
    await this.write(JSON.stringify({ link: 1, deviceId: this.localId }));
  }
  accept(line: string) {
    if (this.closed) return;
    if (new TextEncoder().encode(line).length > MAX_LINK_FRAME)
      throw Error("同步消息过大");
    const value = JSON.parse(line);
    if (!this.open) {
      const hello = helloSchema.parse(value);
      if (
        hello.deviceId === this.localId ||
        (this.peer && hello.deviceId !== this.peer)
      )
        throw Error("设备身份不一致");
      this.peer = hello.deviceId;
      this.incoming?.(this);
      if (this.closed) return;
      this.open = true;
      this.emit("open");
    } else {
      const packet = z.object({ payload: z.unknown() }).strict().parse(value);
      this.emit("data", packet.payload);
    }
  }
  async send(value: unknown) {
    if (!this.open || this.closed) throw Error("连接已断开");
    const line = JSON.stringify({ payload: value });
    if (new TextEncoder().encode(line).length > MAX_LINK_FRAME)
      throw Error("同步消息过大");
    await this.write(line);
  }
  fail() {
    if (!this.closed) {
      this.emit("error", new Error("Tailscale 连接中断"));
      this.close();
    }
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    this.disconnect();
    this.emit("close");
  }
}
