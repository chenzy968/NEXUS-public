import type { NexusPlugin } from "../../plugin-api";

export const storePlugin: NexusPlugin = {
  manifest: {
    id: "store",
    name: "NEXUS Store",
    version: "0.1.0",
    description: "插件市场与主题分发。",
    builtin: true
  }
};
