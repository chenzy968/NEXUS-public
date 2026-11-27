import { CalendarDays, Clock3, ListTodo, NotebookPen, Sparkles } from "lucide-react";
import type { NexusPlugin } from "../../plugin-api";
import {
  AgendaWidget,
  ClockWidget,
  DateWidget,
  IslandHeaderWidget,
  NextClassWidget,
  QuickNoteShortcutWidget
} from "./widgets";

export const islandPlugin: NexusPlugin = {
  manifest: {
    id: "island",
    name: "NEXUS Island",
    version: "0.1.0",
    description: "灵动岛容器与桌面悬浮交互。",
    builtin: true
  },
  widgets: [
    {
      id: "island.clock",
      pluginId: "island",
      name: "时间",
      description: "显示当前时间。",
      icon: Clock3,
      surfaces: {
        compact: { defaultW: 56, defaultH: 24, minW: 48, minH: 22, maxW: 110, maxH: 48 }
      },
      typographySlots: {
        compact: [
          { id: "clock.time", label: "时间文字", defaultFontSize: 17, defaultFontWeight: 650 }
        ]
      },
      render: ClockWidget
    },
    {
      id: "island.date",
      pluginId: "island",
      name: "日期",
      description: "显示月份、日期与星期。",
      icon: CalendarDays,
      surfaces: {
        compact: { defaultW: 80, defaultH: 24, minW: 64, minH: 22, maxW: 120, maxH: 48 }
      },
      typographySlots: {
        compact: [
          { id: "date.value", label: "日期文字", defaultFontSize: 11, defaultFontWeight: 600 }
        ]
      },
      render: DateWidget
    },
    {
      id: "island.header",
      pluginId: "island",
      name: "今日标题",
      description: "展开面板的日期标题与专注状态。",
      icon: Sparkles,
      surfaces: {
        expanded: { defaultW: 684, defaultH: 48, minW: 300, minH: 44, maxW: 1000, maxH: 72 }
      },
      typographySlots: {
        expanded: [
          { id: "header.eyebrow", label: "顶部日期", defaultFontSize: 10, defaultFontWeight: 700 },
          { id: "header.title", label: "主标题", defaultFontSize: 19, defaultFontWeight: 700 },
          { id: "header.focus", label: "专注状态", defaultFontSize: 10, defaultFontWeight: 650 }
        ]
      },
      render: IslandHeaderWidget
    },
    {
      id: "island.next-class",
      pluginId: "island",
      name: "下一节课",
      description: "下一项课程或日程及其地点、时间。",
      icon: Clock3,
      surfaces: {
        compact: { defaultW: 132, defaultH: 24, minW: 90, minH: 22, maxW: 220, maxH: 48 },
        expanded: { defaultW: 394, defaultH: 100, minW: 220, minH: 80, maxW: 500, maxH: 180 }
      },
      typographySlots: {
        compact: [
          { id: "next.compact.title", label: "课程名", defaultFontSize: 12, defaultFontWeight: 700 },
          { id: "next.compact.meta", label: "剩余时间", defaultFontSize: 10, defaultFontWeight: 600 }
        ],
        expanded: [
          { id: "next.expanded.eyebrow", label: "NEXT 标签", defaultFontSize: 10, defaultFontWeight: 700 },
          { id: "next.expanded.title", label: "课程标题", defaultFontSize: 16, defaultFontWeight: 700 },
          { id: "next.expanded.body", label: "课程说明", defaultFontSize: 11, defaultFontWeight: 600 },
          { id: "next.expanded.location", label: "地点", defaultFontSize: 10, defaultFontWeight: 600 }
        ]
      },
      render: NextClassWidget
    },
    {
      id: "island.agenda",
      pluginId: "island",
      name: "今日日程",
      description: "当天的课程与日程列表。",
      icon: ListTodo,
      surfaces: {
        expanded: { defaultW: 280, defaultH: 180, minW: 200, minH: 120, maxW: 400, maxH: 280 }
      },
      typographySlots: {
        expanded: [
          { id: "agenda.eyebrow", label: "TODAY 标签", defaultFontSize: 10, defaultFontWeight: 700 },
          { id: "agenda.title", label: "日程标题", defaultFontSize: 15, defaultFontWeight: 700 },
          { id: "agenda.count", label: "数量标签", defaultFontSize: 9, defaultFontWeight: 700 },
          ...["1", "2", "3"].flatMap((row) => [
            { id: `agenda.row${row}.time`, label: `第 ${row} 行时间`, defaultFontSize: 10, defaultFontWeight: 650 },
            { id: `agenda.row${row}.title`, label: `第 ${row} 行标题`, defaultFontSize: 11, defaultFontWeight: 700 },
            { id: `agenda.row${row}.detail`, label: `第 ${row} 行说明`, defaultFontSize: 9.5, defaultFontWeight: 600 }
          ])
        ]
      },
      render: AgendaWidget
    },
    {
      id: "island.quick-note-shortcut",
      pluginId: "island",
      name: "笔记入口",
      description: "打开最近编辑的 Markdown 笔记。",
      icon: NotebookPen,
      surfaces: {
        expanded: { defaultW: 200, defaultH: 80, minW: 140, minH: 60, maxW: 300, maxH: 140 }
      },
      typographySlots: {
        expanded: [
          { id: "shortcut.label", label: "笔记入口文字", defaultFontSize: 10, defaultFontWeight: 600 }
        ]
      },
      render: QuickNoteShortcutWidget
    }
  ]
};
