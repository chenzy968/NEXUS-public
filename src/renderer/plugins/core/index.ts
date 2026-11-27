import type { NexusPlugin } from "../../plugin-api";

export const corePlugin: NexusPlugin = {
  manifest: {
    id: "core",
    name: "NEXUS Core",
    version: "0.1.0",
    description: "运行时、插件管理、权限与持久化。",
    builtin: true
  }
};
