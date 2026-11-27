import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  CloudSun,
  Code2,
  Database,
  DollarSign,
  Gauge,
  Globe2,
  HeartPulse,
  List,
  Package,
  RefreshCw,
  Rss,
  Server,
  Sparkles,
  Waves,
  Wind,
  type LucideIcon
} from "lucide-react";
import type {
  ForgeIcon,
  ForgePlugin,
  ForgeWidgetDefinition
} from "../../../shared/forge";
import { Typography } from "../../components/Typography";
import type { WidgetDefinition, WidgetViewProps } from "../../plugin-api";

const ICONS: Record<ForgeIcon, LucideIcon> = {
  activity: Activity,
  "cloud-sun": CloudSun,
  code: Code2,
  database: Database,
  dollar: DollarSign,
  gauge: Gauge,
  globe: Globe2,
  "heart-pulse": HeartPulse,
  list: List,
  package: Package,
  rss: Rss,
  server: Server,
  sparkles: Sparkles,
  waves: Waves,
  wind: Wind
};

interface TemplateScope {
  response?: unknown;
  vars?: Record<string, string>;
  item?: unknown;
}

function resolvePath(root: unknown, path: string): unknown {
  if (!path) return root;
  let value = root;
  for (const segment of path.split(".")) {
    if (value === null || value === undefined) return undefined;
    if (Array.isArray(value) && /^\d+$/.test(segment)) {
      value = value[Number(segment)];
    } else if (typeof value === "object") {
      value = (value as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }
  return value;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") {
    return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(value);
  }
  if (typeof value === "boolean") return value ? "是" : "否";
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function renderTemplate(template: string, scope: TemplateScope): string {
  if (!template) return "";
  return template.replace(
    /\{\{\s*(response|vars|item)(?:\.([A-Za-z0-9_.-]+))?\s*\}\}/g,
    (_match, root: "response" | "vars" | "item", path?: string) => {
      const value =
        root === "vars"
          ? resolvePath(scope.vars, path ?? "")
          : resolvePath(scope[root], path ?? "");
      return formatValue(value);
    }
  );
}

function ErrorState({
  compact,
  label,
  error,
  onOpen
}: {
  compact: boolean;
  label: string;
  error: string;
  onOpen?: () => void;
}) {
  if (compact) {
    return (
      <div className="forge-widget forge-widget--compact is-error" title={error}>
        <span className="forge-widget-compact-label">{label}</span>
        <strong>需要设置</strong>
      </div>
    );
  }
  return (
    <div className="forge-widget forge-widget--error">
      <span className="forge-widget-eyebrow">{label} · SETUP NEEDED</span>
      <strong>暂时无法获取数据</strong>
      <p>{error}</p>
      {onOpen ? (
        <button type="button" className="forge-widget-open" onClick={onOpen}>
          打开 API 连接
        </button>
      ) : null}
    </div>
  );
}

function ForgeApiWidget({
  surface,
  definition,
  plugin,
  editing,
  typography
}: WidgetViewProps & {
  definition: ForgeWidgetDefinition;
  plugin: ForgePlugin;
}) {
  const [data, setData] = useState<unknown>(undefined);
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshToken, setRefreshToken] = useState(0);
  const Icon = ICONS[definition.icon];

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    async function load() {
      if (!window.nexus?.forge) {
        setError("Forge 服务不可用。");
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const result = await window.nexus.forge.fetchWidget(plugin.id, definition.id);
        if (cancelled) return;
        if (result.ok) {
          setData(result.data);
          setVariables(result.variables ?? {});
          setError(null);
        } else {
          setError(result.error ?? "API 请求失败。");
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "API 请求失败。");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          timer = window.setTimeout(load, definition.refreshSeconds * 1000);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [definition.id, definition.refreshSeconds, plugin.id, refreshToken]);

  const scope = useMemo<TemplateScope>(
    () => ({ response: data, vars: variables }),
    [data, variables]
  );
  const openForge = () => {
    if (!editing) void window.nexus?.studio.show("ai");
  };

  if (error && data === undefined) {
    return (
      <ErrorState
        compact={surface === "compact"}
        label={definition.display.compact.label}
        error={error}
        onOpen={openForge}
      />
    );
  }

  if (surface === "compact") {
    return (
      <div
        className={[
          "forge-widget",
          "forge-widget--compact",
          `forge-accent--${definition.design.accent}`,
          `forge-compact--${definition.design.compactEmphasis}`
        ].join(" ")}
      >
        <span className="forge-widget-compact-label">
          <Icon size={11} />
          <Typography slot="forge.compact.label" typography={typography}>
            {renderTemplate(definition.display.compact.label, scope)}
          </Typography>
        </span>
        <Typography as="strong" slot="forge.compact.primary" typography={typography}>
          {renderTemplate(definition.display.compact.primary, scope) ||
            (loading ? "…" : "—")}
        </Typography>
        {definition.display.compact.secondary ? (
          <Typography as="small" slot="forge.compact.secondary" typography={typography}>
            {renderTemplate(definition.display.compact.secondary, scope)}
          </Typography>
        ) : null}
      </div>
    );
  }

  const listDefinition = definition.display.expanded.list;
  const listSource = listDefinition
    ? resolvePath(data, listDefinition.source)
    : undefined;
  const list = Array.isArray(listSource)
    ? listSource.slice(0, listDefinition?.maxItems ?? 5)
    : [];

  return (
    <article
      className={[
        "forge-widget",
        "forge-widget--expanded",
        `forge-archetype--${definition.design.archetype}`,
        `forge-accent--${definition.design.accent}`
      ].join(" ")}
    >
      <header className="forge-widget-header">
        <span className="forge-widget-icon"><Icon size={15} /></span>
        <div>
          <Typography slot="forge.expanded.eyebrow" typography={typography}>
            {renderTemplate(definition.display.expanded.eyebrow, scope)}
          </Typography>
          <Typography as="h3" slot="forge.expanded.title" typography={typography}>
            {renderTemplate(definition.display.expanded.title, scope) || definition.name}
          </Typography>
        </div>
        <button
          type="button"
          className="forge-widget-refresh"
          aria-label="刷新数据"
          disabled={loading}
          onClick={(event) => {
            event.stopPropagation();
            setRefreshToken((value) => value + 1);
          }}
        >
          <RefreshCw size={12} className={loading ? "is-spinning" : ""} />
        </button>
      </header>

      {definition.display.expanded.description ? (
        <Typography as="p" slot="forge.expanded.description" typography={typography}>
          {renderTemplate(definition.display.expanded.description, scope)}
        </Typography>
      ) : null}

      {error ? <p className="forge-widget-inline-error">{error}</p> : null}

      {definition.display.expanded.metrics.length ? (
        <div className="forge-widget-metrics">
          {definition.display.expanded.metrics.map((metric, index) => (
            <div className="forge-widget-metric" key={`${metric.label}-${index}`}>
              <Typography
                slot={`forge.expanded.metric.${index}.label`}
                typography={typography}
              >
                {metric.label}
              </Typography>
              <Typography
                as="strong"
                slot={`forge.expanded.metric.${index}.value`}
                typography={typography}
              >
                {renderTemplate(metric.value, scope) || (loading ? "…" : "—")}
              </Typography>
            </div>
          ))}
        </div>
      ) : null}

      {listDefinition ? (
        <div className="forge-widget-list">
          {list.length ? (
            list.map((item, index) => (
              <div className="forge-widget-row" key={index}>
                <span className="forge-widget-row-index">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <Typography
                    as="strong"
                    slot={`forge.expanded.list.${index}.title`}
                    typography={typography}
                  >
                    {renderTemplate(listDefinition.title, { ...scope, item })}
                  </Typography>
                  {listDefinition.detail ? (
                    <Typography
                      as="small"
                      slot={`forge.expanded.list.${index}.detail`}
                      typography={typography}
                    >
                      {renderTemplate(listDefinition.detail, { ...scope, item })}
                    </Typography>
                  ) : null}
                </div>
                {listDefinition.meta ? (
                  <Typography
                    as="time"
                    slot={`forge.expanded.list.${index}.meta`}
                    typography={typography}
                  >
                    {renderTemplate(listDefinition.meta, { ...scope, item })}
                  </Typography>
                ) : null}
              </div>
            ))
          ) : (
            <div className="forge-widget-list-empty">
              {loading ? "正在读取 API…" : "API 暂未返回列表数据"}
            </div>
          )}
        </div>
      ) : null}

      {!listDefinition && !definition.display.expanded.metrics.length ? (
        <p className="forge-widget-body">
          {renderTemplate(
            definition.display.expanded.description || definition.display.compact.primary,
            scope
          ) || (loading ? "正在读取 API…" : "暂无数据")}
        </p>
      ) : null}
    </article>
  );
}

export function forgeWidgetDefinitions(
  plugin: ForgePlugin
): WidgetDefinition[] {
  return plugin.widgets.map((definition) => ({
    id: definition.id,
    pluginId: plugin.id,
    name: definition.name,
    description: definition.description,
    icon: ICONS[definition.icon],
    surfaces: {
      compact: { defaultW: 142, defaultH: 46, minW: 82, minH: 34, maxW: 230, maxH: 70 },
      expanded: { defaultW: 360, defaultH: 190, minW: 240, minH: 120, maxW: 560, maxH: 320 }
    },
    typographySlots: {
      compact: [
        { id: "forge.compact.label", label: "标签", defaultFontSize: 8, defaultFontWeight: 700 },
        { id: "forge.compact.primary", label: "主数值", defaultFontSize: 16, defaultFontWeight: 700 },
        { id: "forge.compact.secondary", label: "辅助信息", defaultFontSize: 8, defaultFontWeight: 600 }
      ],
      expanded: [
        { id: "forge.expanded.eyebrow", label: "插件标签", defaultFontSize: 8, defaultFontWeight: 700 },
        { id: "forge.expanded.title", label: "插件标题", defaultFontSize: 14, defaultFontWeight: 700 },
        { id: "forge.expanded.description", label: "说明", defaultFontSize: 9.5, defaultFontWeight: 500 },
        ...definition.display.expanded.metrics.flatMap((metric, index) => [
          {
            id: `forge.expanded.metric.${index}.label`,
            label: `${metric.label}标签`,
            defaultFontSize: 8,
            defaultFontWeight: 600
          },
          {
            id: `forge.expanded.metric.${index}.value`,
            label: `${metric.label}值`,
            defaultFontSize: 15,
            defaultFontWeight: 700
          }
        ]),
        ...(definition.display.expanded.list
          ? Array.from({ length: definition.display.expanded.list.maxItems }, (_, index) => [
              {
                id: `forge.expanded.list.${index}.title`,
                label: `列表第 ${index + 1} 行标题`,
                defaultFontSize: 10,
                defaultFontWeight: 650
              },
              {
                id: `forge.expanded.list.${index}.detail`,
                label: `列表第 ${index + 1} 行说明`,
                defaultFontSize: 8.5,
                defaultFontWeight: 500
              },
              {
                id: `forge.expanded.list.${index}.meta`,
                label: `列表第 ${index + 1} 行信息`,
                defaultFontSize: 8,
                defaultFontWeight: 600
              }
            ]).flat()
          : [])
      ]
    },
    render: (props) => (
      <ForgeApiWidget
        {...props}
        definition={definition}
        plugin={plugin}
      />
    )
  }));
}
