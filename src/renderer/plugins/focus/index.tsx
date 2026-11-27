import { Timer } from "lucide-react";
import type { NexusPlugin } from "../../plugin-api";
import { FocusWidget } from "./FocusParts";

export const focusPlugin: NexusPlugin = {
  manifest: { id: "focus", name: "专注助手", version: "0.2.1", description: "专注与休息计时，记录每次专注。", builtin: true },
  widgets: [{ id: "focus.timer", pluginId: "focus", name: "专注计时", description: "查看倒计时并开始、暂停或继续专注。", icon: Timer,
    surfaces: { compact: { defaultW: 150, defaultH: 36, minW: 120, minH: 30, maxW: 360, maxH: 60 }, expanded: { defaultW: 240, defaultH: 130, minW: 180, minH: 110, maxW: 400, maxH: 200 } },
    typographySlots: { compact: [{ id: "focus.label", label: "阶段", defaultFontSize: 11, defaultFontWeight: 600 }, { id: "focus.time", label: "倒计时", defaultFontSize: 16, defaultFontWeight: 700 }], expanded: [{ id: "focus.label", label: "阶段", defaultFontSize: 11, defaultFontWeight: 600 }, { id: "focus.time", label: "倒计时", defaultFontSize: 30, defaultFontWeight: 700 }, { id: "focus.task", label: "任务", defaultFontSize: 12, defaultFontWeight: 600 }] }, render: FocusWidget }],
};
