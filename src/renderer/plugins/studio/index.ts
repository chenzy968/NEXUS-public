import type { NexusPlugin } from "../../plugin-api";

export const studioPlugin: NexusPlugin = {
  manifest: {
    id: "studio",
    name: "NEXUS Studio",
    version: "0.1.0",
    description: "布局编辑、插件开发与个性化配置。",
    builtin: true
  }
};
