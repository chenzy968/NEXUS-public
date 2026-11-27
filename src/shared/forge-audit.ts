import type { ForgeWidgetDefinition } from "./forge";

export interface ForgeMappingAudit {
  ok: boolean;
  checked: number;
  warnings: string[];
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

function templates(value: string): string[] {
  return [...value.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)].map(
    (match) => match[1].trim()
  );
}

function responsePaths(value: string): string[] {
  return templates(value)
    .filter((template) => template.startsWith("response."))
    .map((template) => template.slice("response.".length))
    .filter(Boolean);
}

function itemPaths(value: string): string[] {
  return templates(value)
    .filter((template) => template.startsWith("item."))
    .map((template) => template.slice("item.".length))
    .filter(Boolean);
}

export function auditForgeWidget(
  widget: ForgeWidgetDefinition,
  data: unknown
): ForgeMappingAudit {
  const missing = new Set<string>();
  let checked = 0;
  const checkResponseTemplate = (template: string): void => {
    for (const path of responsePaths(template)) {
      checked += 1;
      if (resolvePath(data, path) === undefined) missing.add(`response.${path}`);
    }
  };

  checkResponseTemplate(widget.display.compact.label);
  checkResponseTemplate(widget.display.compact.primary);
  checkResponseTemplate(widget.display.compact.secondary);
  checkResponseTemplate(widget.display.expanded.eyebrow);
  checkResponseTemplate(widget.display.expanded.title);
  checkResponseTemplate(widget.display.expanded.description);
  for (const metric of widget.display.expanded.metrics) {
    checkResponseTemplate(metric.value);
  }

  const list = widget.display.expanded.list;
  if (list) {
    checkResponseTemplate(list.title);
    checkResponseTemplate(list.detail);
    checkResponseTemplate(list.meta);
    const source = resolvePath(data, list.source);
    if (!Array.isArray(source)) {
      missing.add(list.source ? `list.${list.source}` : "response[]");
    } else {
      const itemTemplates = [list.title, list.detail, list.meta].flatMap(itemPaths);
      for (const path of new Set(itemTemplates)) {
        checked += 1;
        const found = source
          .slice(0, 5)
          .some((item) => resolvePath(item, path) !== undefined);
        if (!found) missing.add(`item.${path}`);
      }
    }
  }

  const warnings = [...missing].map(
    (path) => `真实响应中找不到模板字段：${path}`
  );
  return { ok: warnings.length === 0, checked, warnings };
}
