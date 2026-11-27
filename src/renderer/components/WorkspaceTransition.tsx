import { useLayoutEffect, useRef, type ReactNode } from "react";

/** One interruptible animation per navigation, without replaying data updates. */
export function WorkspaceTransition({ view, children }: { view: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = element.animate(
      [{ opacity: 0, transform: "translateY(9px) scale(0.995)" }, { opacity: 1, transform: "none" }],
      { duration: 330, easing: "cubic-bezier(.22,1,.36,1)" }
    );
    return () => animation.cancel();
  }, [view]);
  return <div className="workspace-transition" ref={ref}>{children}</div>;
}
