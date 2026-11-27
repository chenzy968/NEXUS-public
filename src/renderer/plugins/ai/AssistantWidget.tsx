import { ArrowUpRight, Check, Sparkles } from "lucide-react";
import type { WidgetViewProps } from "../../plugin-api";
import { Typography } from "../../components/Typography";
import { useNexusData } from "../../lib/NexusDataContext";

export function AssistantWidget({ surface, typography, editing }: WidgetViewProps) {
  const { aiSettings, lastAiReply, schedule, notes } = useNexusData();
  const configured = Boolean(aiSettings?.apiKeyConfigured);
  const answer = lastAiReply?.replace(/\s+/g, " ").trim().slice(0, 280);

  if (surface === "compact") {
    return (
      <div
        role={editing ? undefined : "button"}
        tabIndex={editing ? undefined : 0}
        title="打开 AI 助手"
        onClick={event => { if (editing) return; event.stopPropagation(); void window.nexus?.studio.show("ai"); }}
        onKeyDown={event => {
          if (!editing && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault(); event.stopPropagation(); void window.nexus?.studio.show("ai");
          }
        }}
        className={`ai-widget ai-widget--compact ${configured ? "is-ready" : "is-unconfigured"}`}
        aria-label={configured ? "NEXUS AI 已配置" : "NEXUS AI 尚未配置"}
      >
        <Sparkles size={14} />
        <Typography slot="ai.compact.label" typography={typography}>
          {configured ? "AI" : "AI 设置"}
        </Typography>
      </div>
    );
  }

  return (
    <article className="ai-widget">
      <div className="ai-widget-heading">
        <span className="ai-orb"><Sparkles size={14} /></span>
        <div>
          <Typography slot="ai.eyebrow" typography={typography} className="eyebrow">
            NEXUS AI · {configured ? "READY" : "SETUP"}
          </Typography>
          <Typography as="h3" slot="ai.title" typography={typography}>
            {answer ? "最近回答" : configured ? "AI 已就绪" : "配置 NEXUS AI"}
          </Typography>
        </div>
      </div>
      <Typography as="p" slot="ai.body" typography={typography}>
        {answer ||
          (configured
            ? "我会结合你的本地日程与笔记摘要回答问题。打开 AI 助手开始对话。"
            : "打开 AI 助手，填写 API Key 与模型后即可使用。密钥由系统安全存储加密。")}
      </Typography>
      <div className="ai-checks">
        <span>
          <Check size={11} />
          <Typography slot="ai.check1" typography={typography}>{schedule.length} 条日程</Typography>
        </span>
        <span>
          <Check size={11} />
          <Typography slot="ai.check2" typography={typography}>{notes.length} 篇笔记</Typography>
        </span>
      </div>
      <button
        type="button"
        className="widget-link"
        onClick={() => {
          if (!editing) void window.nexus?.studio.show("ai");
        }}
      >
        <Typography slot="ai.action" typography={typography}>
          打开 AI 助手
        </Typography>
        <ArrowUpRight size={12} />
      </button>
    </article>
  );
}
