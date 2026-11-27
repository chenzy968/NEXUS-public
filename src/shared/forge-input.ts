export type ForgeSourceKind = "curl" | "openapi" | "json" | "text";

export interface ForgeSourceInspection {
  kind: ForgeSourceKind;
  method: string | null;
  baseUrl: string | null;
  paths: string[];
  containsCredential: boolean;
  warning: string | null;
}

export function sanitizeForgeSource(text: string): string {
  return text
    .replace(
      /(authorization\s*:\s*)(?:bearer|basic)\s+[^\s"'\\]+/gi,
      "$1[REDACTED]"
    )
    .replace(
      /([?&](?:api_key|apikey|access_token|auth_token|token|key)=)[^&\s"']+/gi,
      "$1[REDACTED]"
    )
    .replace(
      /((?<![?&])\b(?:x-)?api[-_]?key|x-auth-token|x-access-token|auth-token|cookie)\s*[:=]\s*["']?[^\s"',;]+/gi,
      "$1: [REDACTED]"
    )
    .replace(/(bearer\s+)[a-z0-9._~+/-]{16,}/gi, "$1[REDACTED]")
    .replace(/(--user\s+|-u\s+)[^\s"']+/gi, "$1[REDACTED]")
    .replace(/(https?:\/\/[^/\s:@]+:)[^@\s/]+@/gi, "$1[REDACTED]@")
    .replace(
      /("(?:api_key|apikey|access_token|auth_token|token|secret)"\s*:\s*")[^"]+/gi,
      "$1[REDACTED]"
    )
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
      "[REDACTED_JWT]"
    )
    .replace(/\b(?:sk|rk)-[A-Za-z0-9_-]{16,}\b/g, "[REDACTED]")
    .replace(
      /\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{20,}\b/g,
      "[REDACTED]"
    )
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED_AWS_KEY]");
}

function safeBaseUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function inspectForgeSource(text: string): ForgeSourceInspection {
  const trimmed = text.trim();
  const containsCredential = sanitizeForgeSource(trimmed) !== trimmed;
  if (!trimmed) {
    return {
      kind: "text",
      method: null,
      baseUrl: null,
      paths: [],
      containsCredential: false,
      warning: null
    };
  }

  if (/^(?:curl\b|\$?\s*curl\b)/i.test(trimmed)) {
    const method =
      trimmed.match(/(?:-X|--request)\s+["']?([A-Za-z]+)/i)?.[1]?.toUpperCase() ??
      "GET";
    const sanitized = sanitizeForgeSource(trimmed);
    const rawUrl =
      sanitized.match(/https?:\/\/[^\s"'\\]+/i)?.[0]?.replace(/[;,]+$/, "") ?? null;
    let path: string | null = null;
    if (rawUrl) {
      try {
        const parsed = new URL(rawUrl);
        path = `${parsed.pathname}${parsed.search}`;
      } catch {
        path = null;
      }
    }
    return {
      kind: "curl",
      method,
      baseUrl: rawUrl ? safeBaseUrl(rawUrl) : null,
      paths: path ? [path] : [],
      containsCredential,
      warning:
        method === "GET"
          ? null
          : "当前 Forge 插件只执行只读 GET 请求，生成时会避开写操作。"
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (
      parsed &&
      typeof parsed === "object" &&
      ("openapi" in parsed || "swagger" in parsed)
    ) {
      const document = parsed as {
        servers?: Array<{ url?: unknown }>;
        paths?: Record<string, unknown>;
      };
      const server = document.servers?.find(
        (candidate) => typeof candidate.url === "string"
      )?.url;
      const paths = Object.keys(document.paths ?? {}).slice(0, 8);
      return {
        kind: "openapi",
        method: null,
        baseUrl: typeof server === "string" ? safeBaseUrl(server) : null,
        paths,
        containsCredential,
        warning: null
      };
    }
    return {
      kind: "json",
      method: null,
      baseUrl: null,
      paths: [],
      containsCredential,
      warning: null
    };
  } catch {
    // Plain API notes and response examples are valid input too.
  }

  const rawUrl = trimmed.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
  return {
    kind: "text",
    method: trimmed.match(/\b(GET|POST|PUT|PATCH|DELETE)\b/i)?.[1]?.toUpperCase() ?? null,
    baseUrl: rawUrl ? safeBaseUrl(rawUrl) : null,
    paths: [],
    containsCredential,
    warning: null
  };
}
