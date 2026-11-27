import { z } from "zod";

const identifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z][A-Za-z0-9_.-]*$/, "标识符只能包含字母、数字、点、横线和下划线");

const templateSchema = z.string().trim().min(1).max(240);
const optionalTemplateSchema = z.string().trim().max(240).default("");

export const forgeIconSchema = z.enum([
  "activity",
  "cloud-sun",
  "code",
  "database",
  "dollar",
  "gauge",
  "globe",
  "heart-pulse",
  "list",
  "package",
  "rss",
  "server",
  "sparkles",
  "waves",
  "wind"
]);

export type ForgeIcon = z.infer<typeof forgeIconSchema>;

export const forgeAuthTypeSchema = z.enum(["none", "bearer", "header", "query"]);
export type ForgeAuthType = z.infer<typeof forgeAuthTypeSchema>;

export const forgeArchetypeSchema = z.enum([
  "metric",
  "monitor",
  "feed",
  "narrative"
]);
export type ForgeArchetype = z.infer<typeof forgeArchetypeSchema>;

export const forgeAccentSchema = z.enum([
  "emerald",
  "ocean",
  "violet",
  "amber",
  "rose",
  "graphite"
]);
export type ForgeAccent = z.infer<typeof forgeAccentSchema>;

export const forgeCompactEmphasisSchema = z.enum(["number", "status", "title"]);
export type ForgeCompactEmphasis = z.infer<typeof forgeCompactEmphasisSchema>;

export const forgeDesignSchema = z
  .object({
    archetype: forgeArchetypeSchema.default("metric"),
    accent: forgeAccentSchema.default("emerald"),
    compactEmphasis: forgeCompactEmphasisSchema.default("number")
  })
  .strict();

export type ForgeDesign = z.infer<typeof forgeDesignSchema>;

const forgeQueryParameterSchema = z
  .object({
    key: identifierSchema,
    value: templateSchema
  })
  .strict();

const forgeMetricSchema = z
  .object({
    label: z.string().trim().min(1).max(40),
    value: templateSchema
  })
  .strict();

const forgeListSchema = z
  .object({
    source: z.string().trim().max(200).default(""),
    title: templateSchema,
    detail: optionalTemplateSchema,
    meta: optionalTemplateSchema,
    maxItems: z.number().int().min(1).max(12).default(5)
  })
  .strict();

export const forgeWidgetSchema = z
  .object({
    id: z
      .string()
      .trim()
      .max(96)
      .regex(
        /^forge-[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*$/,
        "Widget ID 必须形如 forge-weather.current"
      ),
    name: z.string().trim().min(1).max(40),
    description: z.string().trim().min(1).max(160),
    icon: forgeIconSchema.default("sparkles"),
    refreshSeconds: z.number().int().min(30).max(3600).default(300),
    request: z
      .object({
        path: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .startsWith("/", "API 路径必须以 / 开头")
          .refine(
            (value) =>
              !value.includes("..") &&
              !/^[a-z][a-z0-9+.-]*:/i.test(value) &&
              !value.startsWith("//"),
            "API 路径不能跳出已连接地址的主机"
          ),
        query: z.array(forgeQueryParameterSchema).max(12).default([])
      })
      .strict(),
    display: z
      .object({
        compact: z
          .object({
            label: z.string().trim().min(1).max(32),
            primary: templateSchema,
            secondary: optionalTemplateSchema
          })
          .strict(),
        expanded: z
          .object({
            eyebrow: z.string().trim().min(1).max(40),
            title: templateSchema,
            description: optionalTemplateSchema,
            metrics: z.array(forgeMetricSchema).max(4).default([]),
            list: forgeListSchema.optional()
          })
          .strict()
      })
      .strict(),
    design: forgeDesignSchema.default({
      archetype: "metric",
      accent: "emerald",
      compactEmphasis: "number"
    })
  })
  .strict();

export type ForgeWidgetDefinition = z.infer<typeof forgeWidgetSchema>;

export const forgePluginSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z
      .string()
      .trim()
      .max(64)
      .regex(
        /^forge-[a-z0-9][a-z0-9-]{1,48}$/,
        "插件 ID 必须是以 forge- 开头的小写短横线标识"
      ),
    name: z.string().trim().min(1).max(40),
    description: z.string().trim().min(1).max(200),
    version: z
      .string()
      .trim()
      .regex(/^\d+\.\d+\.\d+$/, "版本号必须使用 semver，例如 1.0.0"),
    api: z
      .object({
        defaultBaseUrl: z.string().url().max(1000),
        authType: forgeAuthTypeSchema.default("bearer"),
        authHeader: z.string().trim().min(1).max(100).default("Authorization"),
        authQueryParameter: z.string().trim().min(1).max(100).default("api_key")
      })
      .strict(),
    widgets: z.array(forgeWidgetSchema).min(1).max(4)
  })
  .strict()
  .superRefine((plugin, context) => {
    const ids = new Set<string>();
    for (const [index, widget] of plugin.widgets.entries()) {
      if (!widget.id.startsWith(`${plugin.id}.`)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["widgets", index, "id"],
          message: `Widget ID 必须以 ${plugin.id}. 开头`
        });
      }
      if (ids.has(widget.id)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["widgets", index, "id"],
          message: "Widget ID 不能重复"
        });
      }
      ids.add(widget.id);
      if (
        widget.design.archetype === "feed" &&
        !widget.display.expanded.list
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["widgets", index, "design", "archetype"],
          message: "feed 版式必须声明展开态列表"
        });
      }
    }
  });

export type ForgePlugin = z.infer<typeof forgePluginSchema>;

export const forgeConnectionInputSchema = z
  .object({
    enabled: z.boolean().optional(),
    baseUrl: z.string().url().max(1000),
    authType: forgeAuthTypeSchema,
    authHeader: z.string().trim().min(1).max(100).default("Authorization"),
    authQueryParameter: z.string().trim().min(1).max(100).default("api_key"),
    apiKey: z.string().max(4096).optional(),
    clearApiKey: z.boolean().optional(),
    variables: z.record(z.string(), z.string().max(1000)).default({}),
    headers: z.record(z.string(), z.string().max(2000)).default({})
  })
  .strict();

export type ForgeConnectionInput = z.infer<typeof forgeConnectionInputSchema>;

export const forgeConnectionSchema = z
  .object({
    enabled: z.boolean().optional(),
    baseUrl: z.string().url(),
    authType: forgeAuthTypeSchema,
    authHeader: z.string(),
    authQueryParameter: z.string(),
    apiKeyConfigured: z.boolean(),
    variables: z.record(z.string(), z.string()),
    headers: z.record(z.string(), z.string())
  })
  .strict();

export type ForgeConnection = z.infer<typeof forgeConnectionSchema>;

export const forgeGenerationInputSchema = z
  .object({
    messages: z
      .array(
        z
          .object({
            role: z.enum(["user", "assistant"]),
            content: z.string().trim().min(1).max(20_000)
          })
          .strict()
      )
      .min(1)
      .max(30),
    apiDocs: z.string().max(40_000).optional(),
    currentPlugin: forgePluginSchema.optional()
  })
  .strict();

export type ForgeGenerationInput = z.infer<typeof forgeGenerationInputSchema>;

export interface ForgeGenerationResult {
  ok: boolean;
  status: "ready" | "needs_input" | "invalid";
  reply: string;
  plan: string[];
  questions: string[];
  plugin?: ForgePlugin;
  validationErrors?: string[];
  error?: string;
}

export interface ForgeFetchResult {
  ok: boolean;
  data?: unknown;
  variables?: Record<string, string>;
  fetchedAt?: string;
  status?: number;
  error?: string;
}
