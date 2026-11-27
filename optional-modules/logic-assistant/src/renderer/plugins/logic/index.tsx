import { Code2 } from "lucide-react";
import type { NexusPlugin } from "../../plugin-api";
import { LogicWidget } from "./LogicWidget";

export const logicPlugin: NexusPlugin = {
  manifest: {
    id: "logic-assistant",
    name: "编程助手",
    version: "0.1.0",
    description: "把原“逻辑”编程陪伴助手接入 NEXUS，保留本地状态、记忆与审计。",
    builtin: true
  },
  widgets: [
    {
      id: "logic-assistant.companion",
      pluginId: "logic-assistant",
      name: "编程助手",
      description: "显示后台连接、关系状态、心情和最近一句回应。",
      icon: Code2,
      surfaces: {
        compact: {
          defaultW: 64,
          defaultH: 36,
          minW: 52,
          minH: 30,
          maxW: 92,
          maxH: 48
        },
        expanded: {
          defaultW: 394,
          defaultH: 214,
          minW: 280,
          minH: 180,
          maxW: 540,
          maxH: 280
        }
      },
      typographySlots: {
        compact: [
          {
            id: "logic.compact.label",
            label: "助手标识",
            defaultFontSize: 12,
            defaultFontWeight: 700
          }
        ],
        expanded: [
          {
            id: "logic.eyebrow",
            label: "助手标签",
            defaultFontSize: 10.5,
            defaultFontWeight: 700
          },
          {
            id: "logic.title",
            label: "当前状态",
            defaultFontSize: 17,
            defaultFontWeight: 700
          },
          {
            id: "logic.body",
            label: "最近回应",
            defaultFontSize: 13,
            defaultFontWeight: 500
          },
          {
            id: "logic.metric1",
            label: "指标一",
            defaultFontSize: 11,
            defaultFontWeight: 650
          },
          {
            id: "logic.metric2",
            label: "指标二",
            defaultFontSize: 11,
            defaultFontWeight: 650
          },
          {
            id: "logic.metric3",
            label: "指标三",
            defaultFontSize: 11,
            defaultFontWeight: 650
          },
          {
            id: "logic.action",
            label: "打开工作台",
            defaultFontSize: 12,
            defaultFontWeight: 700
          }
        ]
      },
      render: LogicWidget
    }
  ]
};
