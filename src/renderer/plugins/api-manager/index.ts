import type { NexusPlugin } from "../../plugin-api";
export const apiManagerPlugin: NexusPlugin = {
  manifest: { id: "api-manager", name: "API 管理", version: "0.1.0", description: "管理服务、密钥来源与请求记录。", builtin: true },
};
