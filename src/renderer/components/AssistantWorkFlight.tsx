import { useLayoutEffect, useRef, useState } from "react";
import type { AiChatResult } from "../../shared/domain";
import type { StudioView } from "../../shared/bridge";
import { AssistantRing } from "../plugins/ai/AssistantRing";

export interface WorkStop {
  page: StudioView | "settings";
  labels: string[];
  itemId?: string;
}
interface Point { x: number; y: number }
export interface WorkJourney { stops: WorkStop[]; start: Point }

export function workStops(result: AiChatResult): WorkStop[] {
  const stops: WorkStop[] = [];
  for (const receipt of result.receipts ?? []) {
    const page = receipt.kind === "navigation" ? result.navigation
      : receipt.kind === "course" ? "schedule"
      : receipt.kind === "notes" && receipt.id?.startsWith("memory:") ? "knowledge" : receipt.kind;
    if (!page) continue;
    const previous = stops.at(-1);
    if (previous?.page === page) {
      previous.labels.push(receipt.label);
      previous.itemId ??= receipt.id;
    } else stops.push({ page, labels: [receipt.label], itemId: receipt.id });
  }
  return stops;
}

function center(rect: DOMRect): Point {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

export function AssistantWorkFlight({ journey, origin, onDone }: { journey: WorkJourney; origin: "main" | "side"; onDone(journey: WorkJourney): void }) {
  const mark = useRef<HTMLDivElement>(null);
  const [landed, setLanded] = useState<WorkStop | null>(null);

  useLayoutEffect(() => {
    const icon = mark.current;
    if (!icon) return;
    let cancelled = false;
    let timer = 0;
    let resume: (() => void) | undefined;
    let animation: Animation | undefined;
    let visited: HTMLElement | null = null;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

    function pause(ms: number) {
      return new Promise<void>(resolve => {
        resume = resolve;
        timer = window.setTimeout(resolve, ms);
      });
    }
    async function fly(from: Point, to: Point) {
      const base = (point: Point) => `translate3d(${point.x - 19}px, ${point.y - 19}px, 0)`;
      const arc = { x: (from.x + to.x) / 2, y: Math.max(28, (from.y + to.y) / 2 - 58) };
      icon!.style.transform = base(to);
      animation = icon!.animate([
        { transform: base(from), opacity: .8 },
        { transform: `${base(arc)} rotate(19deg) scale(1.12)`, opacity: 1, offset: .55 },
        { transform: base(to), opacity: 1 },
      ], { duration: reduced ? 0 : 480, easing: "cubic-bezier(.25,.74,.23,1)" });
      await animation.finished.catch(() => undefined);
    }
    async function travel() {
      let from = journey.start;
      setLanded(null);
      for (const stop of journey.stops) {
        visited?.removeAttribute("data-assistant-visited");
        const right = document.querySelector<HTMLElement>(`[data-side-target="${stop.page}"]`);
        const rail = document.querySelector<HTMLElement>(`[data-work-target="${stop.page}"]`);
        visited = (right?.getClientRects().length ? right : rail) ?? document.querySelector(".workspace-side-toggle");
        const bounds = visited?.getBoundingClientRect();
        const to = bounds?.width ? center(bounds) : { x: innerWidth - 52, y: 36 };
        if (right === visited && bounds) to.x = bounds.right - 58;
        await fly(from, to);
        if (cancelled) return;
        visited?.setAttribute("data-assistant-visited", "");
        setLanded(stop);
        from = to;
        await pause(1550);
        if (cancelled) return;
      }
      const home = document.querySelector(origin === "main" ? '[data-work-source="main"] .ai-assistant-position' : '[data-side-target="ai"]');
      const homeRect = home?.getBoundingClientRect();
      if (homeRect?.width) await fly(from, center(homeRect));
      if (!cancelled) onDone(journey);
    }
    void travel();
    return () => {
      cancelled = true;
      animation?.cancel();
      window.clearTimeout(timer);
      resume?.();
      visited?.removeAttribute("data-assistant-visited");
    };
  }, [journey, origin, onDone]);

  return <div className="assistant-work-flight" aria-hidden={landed ? undefined : true}>
    <div className="assistant-work-mark" ref={mark}><AssistantRing activity={landed ? "complete" : "idle"} smiling={false} /></div>
    {landed && <div className="assistant-work-receipt" role="status">{landed.labels.map((label, index) => <span key={index}>{label}</span>)}</div>}
  </div>;
}
