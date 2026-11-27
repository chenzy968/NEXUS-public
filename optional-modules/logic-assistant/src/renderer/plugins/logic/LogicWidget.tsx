import { Activity, ArrowUpRight, Code2 } from "lucide-react";
import type { WidgetViewProps } from "../../plugin-api";
import { Typography } from "../../components/Typography";
import { useNexusData } from "../../lib/NexusDataContext";

export function LogicWidget({ surface, typography, editing }: WidgetViewProps) {
  const { logicStatus, logicSnapshot, logicMessages } = useNexusData();
  const connected = Boolean(logicStatus?.connected);
  const state = logicSnapshot?.state;
  const latest = [...logicMessages]
    .reverse()
    .find((message) => message.who === "logic" && message.text.trim());

  if (surface === "compact") {
    return (
      <div
        className={`logic-widget logic-widget--compact ${connected ? "is-online" : "is-offline"}`}
        aria-label={connected ? "编程助手已连接" : "编程助手未连接"}
      >
        <span className="logic-signal" />
        <Code2 size={13} />
        <Typography slot="logic.compact.label" typography={typography}>
          逻辑
        </Typography>
      </div>
    );
  }

  return (
    <article className={`logic-widget logic-widget--expanded ${connected ? "is-online" : "is-offline"}`}>
      <header className="logic-widget-header">
        <span className="logic-widget-mark">
          <Code2 size={15} />
        </span>
        <div>
          <Typography slot="logic.eyebrow" typography={typography} className="eyebrow">
            PROJECT COMPANION · {connected ? "LIVE" : "OFFLINE"}
          </Typography>
          <Typography as="h3" slot="logic.title" typography={typography}>
            {connected ? state?.attitude_name || "她在看着你" : "连接编程助手"}
          </Typography>
        </div>
        <span className={`logic-live-pill ${connected ? "is-live" : ""}`}>
          <i />
          {connected ? "在线" : "未连接"}
        </span>
      </header>

      <Typography as="p" slot="logic.body" typography={typography} className="logic-widget-quote">
        {latest?.text.replace(/\s+/g, " ").trim().slice(0, 220) ||
          (connected
            ? "后台已连接。她会继续监听文件、编译与工作状态。"
            : "启动原工程后台，在 NEXUS 内继续对话与查看真实状态。")}
      </Typography>

      <div className="logic-widget-metrics">
        <span>
          <Activity size={11} />
          <Typography slot="logic.metric1" typography={typography}>
            {connected ? state?.mood_word || "心情未知" : "本地服务"}
          </Typography>
        </span>
        <span>
          <Typography slot="logic.metric2" typography={typography}>
            {connected ? `关系 ${state?.affinity ?? 0}` : logicStatus?.lastError ? "需要处理" : "可启动"}
          </Typography>
        </span>
        <span>
          <Typography slot="logic.metric3" typography={typography}>
            {connected ? `今日 ${state?.budget_used ?? 0}/${state?.budget_total ?? 0}` : "原数据保留"}
          </Typography>
        </span>
      </div>

      <button
        type="button"
        className="widget-link logic-widget-action"
        onClick={() => {
          if (!editing) void window.nexus?.studio.show("logic");
        }}
      >
        <Typography slot="logic.action" typography={typography}>
          {connected ? "打开工作台" : "查看并启动"}
        </Typography>
        <ArrowUpRight size={12} />
      </button>
    </article>
  );
}
