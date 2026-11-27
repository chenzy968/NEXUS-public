import { useEffect } from "react";
import {
  PeerSync,
  type PeerSyncStore,
  type PeerSyncStatus,
} from "../shared/peer-sync";
import type { PeerInvite } from "../shared/replica";
interface AgentBridge extends PeerSyncStore {
  report(status: PeerSyncStatus): Promise<void>;
  onCommand(
    callback: (value: {
      type: "restart" | "sync" | "pair";
      invite?: PeerInvite;
    }) => void,
  ): () => void;
}
export function SyncAgent() {
  useEffect(() => {
    const api = (window as unknown as { nexusSyncAgent: AgentBridge })
      .nexusSyncAgent;
    let engine: PeerSync | undefined,
      chain = Promise.resolve(),
      closed = false;
    const restart = async () => {
      engine?.stop();
      if (closed) return;
      engine = new PeerSync(api, (status) => void api.report(status));
      await engine.start();
    };
    const execute = (operation: () => Promise<unknown>) => {
      chain = chain.then(operation).then(
        () => undefined,
        (error) =>
          api.report({
            state: "error",
            message: error instanceof Error ? error.message : "同步暂时不可用",
            peers: [],
          }),
      );
    };
    execute(restart);
    const stop = api.onCommand((command) =>
      execute(async () => {
        if (command.type === "restart") await restart();
        else if (command.type === "sync") await engine?.sync();
        else if (command.invite) await engine?.pair(command.invite);
      }),
    );
    return () => {
      closed = true;
      stop();
      engine?.stop();
    };
  }, []);
  return null;
}
