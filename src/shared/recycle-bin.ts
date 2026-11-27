export const recycleRetentionDays = 30;
export const recycleRetentionMs = recycleRetentionDays * 86_400_000;

export interface RecycleItem {
  id: string;
  kind: "schedule" | "note";
  title: string;
  deletedAt: string;
  expiresAt: string;
  detail?: string;
}
