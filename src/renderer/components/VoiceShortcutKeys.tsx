import { Keyboard } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { voiceShortcutFromKey } from "../../shared/voice-shortcut";

export function ShortcutKeys({ value }: { value: string }) {
  return <span className="voice-keycaps" aria-label={value}>
    {value.split("+").map(key => <kbd key={key}>{key === "Space" ? "空格" : key}</kbd>)}
  </span>;
}

export function VoiceShortcutKeys({ value, onChange, disabled }: {
  value: string;
  onChange(value: string): void;
  disabled?: boolean;
}) {
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState("");
  const requested = useRef(false);

  function stop() {
    if (!requested.current) return;
    requested.current = false;
    setCapturing(false);
    void window.nexus?.voice.captureShortcut(false).catch(console.warn);
  }

  useEffect(() => {
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("blur", stop);
      if (requested.current) void window.nexus?.voice.captureShortcut(false).catch(console.warn);
    };
  }, []);

  async function begin() {
    if (requested.current) { stop(); return; }
    setError("");
    requested.current = true;
    try {
      await window.nexus?.voice.captureShortcut(true);
      if (requested.current) setCapturing(true);
    } catch {
      stop();
      setError("暂时无法读取按键，请重试。");
    }
  }

  function capture(event: KeyboardEvent<HTMLButtonElement>) {
    if (!requested.current || event.key === "Tab") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") { stop(); return; }
    if (event.repeat || ["Control", "Alt", "Shift", "Meta"].includes(event.key)) return;
    const next = voiceShortcutFromKey(event);
    if (!next) {
      setError(event.ctrlKey && event.shiftKey && !event.altKey && event.code === "Space"
        ? "Ctrl + Shift + 空格已用于速记。"
        : "请用至少两个修饰键，加字母、数字、空格或功能键。");
      return;
    }
    setError("");
    stop();
    onChange(next);
  }

  return <div className="voice-shortcut-entry">
    <button
      type="button"
      className="voice-shortcut-keyfield"
      aria-label="录入快捷键"
      aria-pressed={capturing}
      disabled={disabled}
      onClick={() => void begin()}
      onKeyDown={capture}
      onBlur={stop}
    >
      {capturing ? <span className="voice-listening-label"><i />按下你的组合键</span> : <ShortcutKeys value={value} />}
      <span className="voice-keyfield-action"><Keyboard size={16} />{capturing ? "取消" : "改键"}</span>
    </button>
    {error && <p className="voice-guide-error" role="alert">{error}</p>}
  </div>;
}
