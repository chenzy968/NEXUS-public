import { useEffect, useRef } from "react";
import { X } from "lucide-react";

export function TimetableSettings({ truncateTitles, lookAheadDays, onChange, onLookAheadChange, onClose }: {
  truncateTitles: boolean; lookAheadDays: number; onChange(value: boolean): void; onLookAheadChange(value: number): void; onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const node = dialog.current!; node.showModal(); return () => node.close(); }, []);
  return <dialog className="timetable-settings" ref={dialog} aria-labelledby="timetable-settings-title" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header><h2 id="timetable-settings-title">日程设置</h2><button type="button" className="icon-button" aria-label="关闭日程设置" onClick={onClose}><X size={16} /></button></header>
    <label className="timetable-setting-toggle"><span>省略过长名称</span><input type="checkbox" role="switch" checked={truncateTitles} onChange={event => onChange(event.target.checked)} /></label>
    <p>关闭后换行显示完整名称。</p>
    <label className="calendar-lookahead-setting"><span>多看下周</span><select aria-label="多看下周几天" value={lookAheadDays} onChange={event => onLookAheadChange(Number(event.target.value))}>{Array.from({ length: 7 }, (_, index) => <option key={index} value={index}>{index ? `${index} 天` : "不延伸"}</option>)}</select></label>
    <p>在「今天」视图中，用下周的日期替换本周已经过去的日期，始终显示 7 天。</p>
    <footer><button type="button" className="plugin-primary-button" onClick={onClose}>完成</button></footer>
  </dialog>;
}
