import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { useEffect, useRef } from "react";

export interface SharedFile { id:string; uri:string; name:string; mime:string }
export interface IncomingShare { text?:string; files?:SharedFile[]; notice?:string }
interface IncomingBridge {
  takePending(): Promise<{batches: IncomingShare[]}>;
  release(input: {id:string}): Promise<void>;
  addListener(event: "available", listener: () => void): Promise<PluginListenerHandle>;
}
const native = registerPlugin<IncomingBridge>("NexusIncoming");

export async function openSharedFile(source: SharedFile): Promise<File> {
  const response = await fetch(Capacitor.convertFileSrc(source.uri));
  if (!response.ok) throw Error("无法读取附件。");
  return new File([await response.blob()], source.name, {type:source.mime});
}

export function useIncomingShare(receive: (share: IncomingShare) => Promise<void>, onError: (message:string) => void) {
  const latest = useRef({receive, onError});
  latest.current = {receive, onError};
  useEffect(() => {
    if (!Capacitor.isPluginAvailable("NexusIncoming")) return;
    let stopped = false;
    let chain = Promise.resolve();
    const drain = () => {
      chain = chain.then(async () => {
        if (stopped) return;
        for (const share of (await native.takePending()).batches) {
          try {
            if (!stopped) await latest.current.receive(share);
          } catch {
            if (!stopped) latest.current.onError("无法读取分享内容。");
          } finally {
            await Promise.allSettled((share.files ?? []).map(({id}) => native.release({id})));
          }
        }
      }).catch(() => { if (!stopped) latest.current.onError("无法读取分享内容。"); });
    };
    const listen = native.addListener("available", drain);
    void listen.then(drain).catch(() => { if (!stopped) latest.current.onError("无法打开系统分享。"); });
    return () => {
      stopped = true;
      void listen.then(handle => handle.remove()).catch(() => undefined);
    };
  }, []);
}
