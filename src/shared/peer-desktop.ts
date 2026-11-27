import type { PeerSettings, ReplicaConflict, ReplicaKind } from "./replica";
import type { PeerSyncStatus } from "./peer-sync";
export type PublicPeerSettings = Omit<PeerSettings, "peers" | "turn"> & {
  peers: { id: string; name: string; pairedAt: string }[];
  turn: Omit<PeerSettings["turn"], "credential"> & {
    credentialConfigured: boolean;
  };
};
export interface DesktopSyncSnapshot {
  settings: PublicPeerSettings;
  status: PeerSyncStatus;
  counts: Record<ReplicaKind, number>;
  conflicts: ReplicaConflict[];
  error?: string;
}
