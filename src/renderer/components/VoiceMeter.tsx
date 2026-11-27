import { useEffect, useRef } from "react";

const weights = Array.from({ length: 37 }, (_, index) => {
  const offset = (index - 18) / 18;
  return 0.18 + 0.82 * Math.exp(-3.5 * offset * offset);
});

export function VoiceMeter({ live, readLevel }: { live: boolean; readLevel(): number }) {
  const meter = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!live || !meter.current) return;
    const bars = Array.from(meter.current.children) as HTMLElement[];
    let frame = 0;
    let level = 0;
    function animate(now: number) {
      const target = Math.min(1, readLevel() * 6);
      level += (target - level) * (target > level ? 0.27 : 0.13);
      bars.forEach((bar, index) => {
        const shape = 0.57 + 0.43 * Math.sin(index * 0.52 - now * 0.008);
        const height = 0.055 + level * weights[index] * shape;
        bar.style.transform = `scaleY(${height})`;
        bar.style.opacity = String(0.34 + Math.min(0.66, height * 1.25));
      });
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(frame);
      bars.forEach(bar => { bar.style.transform = ""; bar.style.opacity = ""; });
    };
  }, [live, readLevel]);

  return <div ref={meter} className={`voice-meter${live ? " is-live" : ""}`} aria-hidden="true">
    {weights.map((_, index) => <i key={index} />)}
  </div>;
}
