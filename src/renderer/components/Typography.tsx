import type { CSSProperties, ReactNode } from "react";
import type { TypographyStyle } from "../../shared/layout";
import { fontFamilyWithFallback } from "../../shared/typography";

type TextTag = "span" | "strong" | "time" | "small" | "p" | "h2" | "h3" | "div";

interface TypographyProps {
  as?: TextTag;
  slot: string;
  typography: Record<string, TypographyStyle>;
  className?: string;
  style?: CSSProperties;
  title?: string;
  children: ReactNode;
}

export function Typography({
  as: Tag = "span",
  slot,
  typography,
  className,
  style,
  title,
  children
}: TypographyProps) {
  const override = typography[slot];
  return (
    <Tag
      className={className}
      data-type-slot={slot}
      title={title}
      style={{
        ...style,
        ...(override?.fontFamily ? { fontFamily: fontFamilyWithFallback(override.fontFamily) } : {}),
        ...(override?.fontSize ? { fontSize: `${override.fontSize}px` } : {}),
        ...(override?.fontWeight ? { fontWeight: override.fontWeight } : {})
      }}
    >
      {children}
    </Tag>
  );
}
