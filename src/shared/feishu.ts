import { z } from "zod";

export const feishuAppId = z.string().trim().regex(/^cli_[a-zA-Z0-9]{1,100}$/, "请输入飞书自建应用的 App ID。");
export const feishuChatId = z.string().regex(/^oc_[a-zA-Z0-9]{1,100}$/);
export const feishuGroupSchema = z.object({ id: feishuChatId, name: z.string().trim().min(1).max(160) });
export const feishuConnectSchema = z.object({
  appId: feishuAppId,
  secret: z.string().trim().max(1024).optional(),
}).strict();
export const feishuSyncSettingsSchema = z.object({
  enabled: z.boolean(),
  groupIds: z.array(feishuChatId).max(20),
}).strict();

export type FeishuGroup = z.infer<typeof feishuGroupSchema>;
export type FeishuConnectInput = z.infer<typeof feishuConnectSchema>;
export type FeishuSyncSettings = z.infer<typeof feishuSyncSettingsSchema>;

export interface FeishuSnapshot {
  appId: string;
  connected: boolean;
  enabled: boolean;
  groups: FeishuGroup[];
  selectedIds: string[];
  syncing: boolean;
  lastSyncAt: string | null;
  lastAdded: number;
  error: string;
}
