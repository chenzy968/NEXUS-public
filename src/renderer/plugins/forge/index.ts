import type { NexusPlugin } from "../../plugin-api";

export const forgePlugin: NexusPlugin = {
  manifest: {
    id: "forge",
    name: "NEXUS Forge",
    version: "0.1.0",
    description: "用 AI 和外部 API 生成、安装与迭代声明式插件。",
    builtin: true
  }
};
