import { networkInterfaces } from "node:os";
import { createServer, type Socket, type Server } from "node:net";
import {
  JsonLink,
  LinkEvents,
  MAX_LINK_FRAME,
  isTailnetHost,
  type SyncPeer,
} from "../../shared/sync-link.ts";
import type { PeerSettings } from "../../shared/replica.ts";

export function localTailnetHost(): string {
  for (const [name, addresses] of Object.entries(networkInterfaces()))
    if (/tailscale/i.test(name))
      for (const address of addresses ?? [])
        if (address.family === "IPv4" && isTailnetHost(address.address))
          return address.address;
  return "";
}
export function socketLink(
  socket: Socket,
  localId: string,
  remoteId?: string,
  incoming?: (link: JsonLink) => void,
): JsonLink {
  const link = new JsonLink(
    localId,
    remoteId,
    (line) =>
      new Promise<void>((resolve, reject) => {
        if (socket.destroyed) {
          reject(Error("连接已断开"));
          return;
        }
        socket.write(line + "\n", (error) =>
          error ? reject(error) : resolve(),
        );
      }),
    () => socket.destroy(),
    incoming,
  );
  let pending = Buffer.alloc(0);
  const first = setTimeout(() => link.close(), 10000);
  link.on("open", () => clearTimeout(first));
  link.on("close", () => clearTimeout(first));
  socket.setNoDelay(true);
  socket.setKeepAlive(true, 15000);
  socket.setTimeout(45000);
  socket.on("timeout", () => link.close());
  socket.on("error", () => link.fail());
  socket.on("close", () => link.close());
  socket.on("data", (chunk) => {
    try {
      pending = Buffer.concat([pending, chunk]);
      let end: number;
      while ((end = pending.indexOf(10)) !== -1) {
        if (end > MAX_LINK_FRAME) throw Error("消息过大");
        const line = new TextDecoder("utf-8", { fatal: true }).decode(
          pending.subarray(0, end),
        );
        pending = pending.subarray(end + 1);
        if (line === '{"pong":true}') continue;
        if (line === '{"ping":true}') {
          socket.write('{"pong":true}\n');
          continue;
        }
        link.accept(line);
        if (link.closed) break;
      }
      if (pending.length > MAX_LINK_FRAME) throw Error("消息过大");
    } catch {
      link.fail();
    }
  });
  void link.start().catch(() => link.fail());
  return link;
}
class TailnetServer extends LinkEvents implements SyncPeer {
  open = false;
  destroyed = false;
  disconnected = false;
  private server?: Server;
  private links = new Set<JsonLink>();
  private opening = false;
  private heartbeat: ReturnType<typeof setInterval>;
  private settings: PeerSettings;
  constructor(settings: PeerSettings) {
    super();
    this.settings = settings;
    this.heartbeat = setInterval(() => {
      for (const socket of this.sockets)
        if (!socket.destroyed) socket.write('{"ping":true}\n');
    }, 15000);
    setTimeout(() => this.reconnect(), 0);
  }
  private sockets = new Set<Socket>();
  reconnect() {
    if (this.destroyed || this.open || this.opening) return;
    this.opening = true;
    const host = localTailnetHost();
    if (!host || host !== this.settings.tailnet.host) {
      this.opening = false;
      this.disconnected = true;
      this.emit("error", {
        type: "network",
        message: "请先连接电脑的 Tailscale，再保存同步设置。",
      });
      return;
    }
    const server = createServer((socket) => {
      const remote = (socket.remoteAddress ?? "").replace(/^::ffff:/, "");
      if (!isTailnetHost(remote) || this.sockets.size >= 24) {
        socket.destroy();
        return;
      }
      this.sockets.add(socket);
      const link = socketLink(
        socket,
        this.settings.deviceId,
        undefined,
        (conn) => this.emit("connection", conn),
      );
      this.links.add(link);
      socket.on("close", () => {
        this.sockets.delete(socket);
        this.links.delete(link);
      });
    });
    this.server = server;
    server.on("error", () => {
      this.opening = false;
      this.open = false;
      this.disconnected = true;
      this.emit("error", {
        type: "network",
        message: "Tailscale 同步端口不可用，请检查是否重复运行或端口被占用。",
      });
    });
    server.listen(
      { host, port: this.settings.tailnet.port, exclusive: true },
      () => {
        this.opening = false;
        if (this.destroyed) {
          server.close();
          return;
        }
        this.open = true;
        this.disconnected = false;
        this.emit("open");
      },
    );
  }
  connect(): JsonLink {
    throw Error("请在手机粘贴电脑的 Tailscale 配对口令。");
  }
  destroy() {
    this.destroyed = true;
    this.open = false;
    clearInterval(this.heartbeat);
    for (const link of this.links) link.close();
    for (const socket of this.sockets) socket.destroy();
    this.server?.close();
  }
}
export async function createTailnetServer(
  settings: PeerSettings,
): Promise<SyncPeer> {
  return new TailnetServer(settings);
}
