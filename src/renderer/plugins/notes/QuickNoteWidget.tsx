import type { WidgetViewProps } from "../../plugin-api";
import { Typography } from "../../components/Typography";
import { ArrowUpRight } from "lucide-react";
import { useNexusData } from "../../lib/NexusDataContext";

export function QuickNoteWidget({ typography, editing }: WidgetViewProps) {
  const { notes } = useNexusData();
  const latest = notes[0] ?? null;
  return (
    <article className="note-widget">
      <div className="widget-heading">
        <div>
          <Typography slot="note.eyebrow" typography={typography} className="eyebrow">
            NOTE · MARKDOWN
          </Typography>
          <Typography as="h3" slot="note.title" typography={typography}>
            {latest?.title ?? "暂无笔记"}
          </Typography>
        </div>
        <button
          type="button"
          className="note-open-button"
          aria-label="打开 NEXUS Notes"
          onClick={() => {
            if (!editing) void window.nexus?.studio.show("notes");
          }}
        >
          <ArrowUpRight size={13} />
        </button>
      </div>
      <Typography as="p" slot="note.body" typography={typography}>
        {latest?.excerpt || "打开 NEXUS Notes，创建你的第一篇 Markdown 笔记。"}
      </Typography>
    </article>
  );
}
