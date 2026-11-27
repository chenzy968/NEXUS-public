export const DEFAULT_FONT_FAMILY =
  '"Microsoft YaHei", "微软雅黑", "Microsoft YaHei UI", sans-serif';

/** An explicit user font takes precedence; unknown fonts fall back to YaHei before generic fonts. */
export function fontFamilyWithFallback(value?: string): string {
  if (
    !value?.trim() ||
    /^(inherit|initial|unset|system-ui|sans-serif|serif|monospace)$/i.test(
      value.trim(),
    )
  )
    return DEFAULT_FONT_FAMILY;
  const families = value
    .split(",")
    .map((item) => item.trim())
    .filter(
      (item) => item && !/^(system-ui|sans-serif|serif|monospace)$/i.test(item),
    );
  if (!families.length) return DEFAULT_FONT_FAMILY;
  if (
    families.some((item) =>
      /^(?:["']?Microsoft YaHei["']?|["']?微软雅黑["']?)$/i.test(item),
    )
  )
    return [...families, "sans-serif"].join(", ");
  return `${families.join(", ")}, ${DEFAULT_FONT_FAMILY}`;
}
