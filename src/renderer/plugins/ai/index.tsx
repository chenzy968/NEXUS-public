import { Sparkles } from "lucide-react";
import type { NexusPlugin } from "../../plugin-api";
import { AssistantWidget } from "./AssistantWidget";

export const aiPlugin: NexusPlugin = {
  manifest: {
    id: "ai",
    name: "NEXUS AI",
    version: "0.1.0",
    description: "上下文感知的桌面 AI 助手。",
    builtin: true
  },
  widgets: [
    {
      id: "ai.assistant",
      pluginId: "ai",
      name: "AI 助手",
      description: "显示 AI 建议、当前上下文与快捷操作。",
      icon: Sparkles,
      surfaces: {
        compact: { defaultW: 32, defaultH: 24, minW: 32, minH: 22, maxW: 70, maxH: 48 },
        expanded: { defaultW: 394, defaultH: 174, minW: 260, minH: 100, maxW: 500, maxH: 250 }
      },
      typographySlots: {
        compact: [
          { id: "ai.compact.label", label: "AI 标识", defaultFontSize: 11, defaultFontWeight: 700 }
        ],
        expanded: [
          { id: "ai.eyebrow", label: "AI 标签", defaultFontSize: 10, defaultFontWeight: 700 },
          { id: "ai.title", label: "简报标题", defaultFontSize: 15, defaultFontWeight: 700 },
          { id: "ai.body", label: "简报正文", defaultFontSize: 11, defaultFontWeight: 600 },
          { id: "ai.check1", label: "状态一", defaultFontSize: 9.5, defaultFontWeight: 600 },
          { id: "ai.check2", label: "状态二", defaultFontSize: 9.5, defaultFontWeight: 600 },
          { id: "ai.action", label: "操作文字", defaultFontSize: 10, defaultFontWeight: 700 }
        ]
      },
      render: AssistantWidget
    }
  ]
};
