import { GraduationCap } from "lucide-react";
import type { NexusPlugin, WidgetViewProps } from "../../plugin-api";
import { Typography } from "../../components/Typography";
import { useNexusData } from "../../lib/NexusDataContext";

function CampusWidget({ surface, typography }: WidgetViewProps) {
  const { schedule } = useNexusData();
  const next = schedule.filter(event => event.notes.startsWith("课表导入 ·") && Date.parse(event.endAt) > Date.now()).sort((a, b) => a.startAt.localeCompare(b.startAt))[0];
  const time = next ? new Date(next.startAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "把课表带到桌面";
  return <button className={`campus-widget campus-widget--${surface}`} type="button" onClick={() => void window.nexus?.studio.show("schedule")}><span className="campus-widget-icon"><GraduationCap size={surface === "compact" ? 15 : 22} strokeWidth={1.6} /></span><span><Typography as="strong" slot="campus.title" typography={typography}>{next?.title ?? "我的课表"}</Typography>{surface === "expanded" ? <Typography slot="campus.detail" typography={typography}>{time}{next?.location ? ` · ${next.location}` : ""}</Typography> : null}</span></button>;
}
export const timetablePlugin: NexusPlugin = {
  manifest: { id: "timetable", name: "Excel 课表", version: "0.2.0", description: "读取教务 Excel 课表，识别单双周与节次，同步到日程和灵动岛。", builtin: true },
  widgets: [{ id: "timetable.next-class", pluginId: "timetable", name: "校园 · 下一节课", description: "显示 Excel 导入的下一次课程，点击打开日程。", icon: GraduationCap, surfaces: { compact: { defaultW: 126, defaultH: 36, minW: 88, minH: 30 }, expanded: { defaultW: 280, defaultH: 88, minW: 180, minH: 72 } }, typographySlots: { compact: [{ id: "campus.title", label: "课程名称", defaultFontSize: 11, defaultFontWeight: 600 }], expanded: [{ id: "campus.title", label: "课程名称", defaultFontSize: 15, defaultFontWeight: 650 }, { id: "campus.detail", label: "上课信息", defaultFontSize: 11, defaultFontWeight: 450 }] }, render: CampusWidget }]
};
