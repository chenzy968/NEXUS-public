import { NotebookPen } from "lucide-react";
import type { NexusPlugin } from "../../plugin-api";
import { QuickNoteWidget } from "./QuickNoteWidget";

export const notesPlugin: NexusPlugin = {
  manifest: {
    id: "notes",
    name: "NEXUS Notes",
    version: "0.1.0",
    description: "本地 Markdown 笔记与知识关联。",
    builtin: true
  },
  widgets: [
    {
      id: "notes.quick-note",
      pluginId: "notes",
      name: "最近笔记",
      description: "展示最近编辑的 Markdown 笔记摘要。",
      icon: NotebookPen,
      surfaces: {
        expanded: { defaultW: 280, defaultH: 94, minW: 180, minH: 80, maxW: 400, maxH: 200 }
      },
      typographySlots: {
        expanded: [
          { id: "note.eyebrow", label: "笔记标签", defaultFontSize: 10, defaultFontWeight: 700 },
          { id: "note.title", label: "笔记标题", defaultFontSize: 15, defaultFontWeight: 700 },
          { id: "note.body", label: "笔记摘要", defaultFontSize: 11, defaultFontWeight: 600 }
        ]
      },
      render: QuickNoteWidget
    }
  ]
};
