import { useCallback, useEffect, useRef, useState } from "react";
import { chooseHomeGreeting, ORDINARY_OPENINGS_BETWEEN_CONTEXT } from "../../../shared/home-greeting";
import { useNexusData } from "../../lib/NexusDataContext";

const greetingHistoryKey = "nexus.home-greeting.v1";

function readGreetingHistory() {
  try {
    const history = JSON.parse(localStorage.getItem(greetingHistoryKey) ?? "null");
    if (typeof history?.line === "string" && Number.isInteger(history.ordinaryOpenings) && history.ordinaryOpenings >= 0) {
      return { line: history.line as string, ordinaryOpenings: history.ordinaryOpenings as number };
    }
  } catch { /* Use the default rotation. */ }
  return { line: null, ordinaryOpenings: ORDINARY_OPENINGS_BETWEEN_CONTEXT };
}

export function HomeGreeting({ selected }: { selected: boolean }) {
  const { schedule, scheduleReady } = useNexusData();
  const [openedAt, setOpenedAt] = useState(Date.now);
  const [shown, setShown] = useState(() => !document.hidden);
  const [greeting, setGreeting] = useState("");
  const lastSelection = useRef<number | null>(null);

  const reopen = useCallback(() => {
    const now = Date.now();
    setOpenedAt(previous => now - previous < 150 ? previous : now);
  }, []);

  useEffect(() => {
    if (selected) reopen();
  }, [selected, reopen]);
  useEffect(() => {
    const studio = window.nexus?.studio;
    const stopShown = studio?.onShown(() => {
      setShown(true);
      reopen();
    });
    const stopHiding = studio?.onHiding(() => setShown(false));
    return () => {
      stopShown?.();
      stopHiding?.();
    };
  }, [reopen]);

  useEffect(() => {
    if (!selected || !shown || !scheduleReady || lastSelection.current === openedAt) return;
    lastSelection.current = openedAt;
    const next = chooseHomeGreeting(schedule, openedAt, readGreetingHistory());
    localStorage.setItem(greetingHistoryKey, JSON.stringify(next));
    setGreeting(next.line);
  }, [openedAt, schedule, scheduleReady, selected, shown]);

  return <div className="ai-empty-state">{greeting && <strong key={greeting}>{greeting}</strong>}</div>;
}
