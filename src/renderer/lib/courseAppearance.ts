import type { CSSProperties } from "react";
import { courseAppearance } from "../../shared/timetable-appearance";

export function courseCardStyle(color?: string, opacity?: number): CSSProperties | undefined {
  const appearance = courseAppearance(color, opacity);
  if (!appearance) return undefined;
  return {
    backgroundColor: appearance.background, borderLeft: `2px solid ${appearance.edge}`,
    "--course-ink": appearance.ink
  } as CSSProperties;
}
