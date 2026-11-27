import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowUp, Bell, CalendarDays, Check, ChevronRight, Laptop, Mic, Moon, NotebookPen, Plus, Settings, Smartphone } from "lucide-react";
import type { FocusDndControls } from "./focus-dnd";
import type { SettingsSection } from "./Settings";
import "./mobile-welcome.css";

const pageCopy = {
  navigation: {title:"右滑，打开导航", text:"从屏幕左侧向右划，或点左上角的 NEXUS。日程、笔记、记忆和设置都在这里。"},
  composer: {title:"用文字、语音或图片提问", text:"长按输入框开始听写，点「＋」添加图片或文件。也可从其他应用把附件分享给 NEXUS。"},
  sync: {title:"连接手机和电脑", text:"两端连接 Tailscale 后，在电脑的「设置 → 手机同步」生成口令，再粘贴到手机的「设备同步」。"},
  focus: {title:"专注时的手机通知", text:"电脑开始专注时，已同步的手机可以跟随进入免打扰。这个选项以后也能改。"},
  ready: {title:"开始使用 NEXUS", text:"可以先用日程和笔记，需要时再配置 AI 模型或连接电脑。"},
} as const;

type Step = keyof typeof pageCopy;

function WelcomeIllustration({ step, quiet }: { step: Step; quiet: boolean }) {
  if (step === "navigation") return <div className="welcome-illustration welcome-mini-app" aria-hidden="true">
    <div className="welcome-mini-drawer">
      <strong>NEXUS</strong>
      <span><CalendarDays size={14} />日程</span>
      <span><NotebookPen size={14} />笔记</span>
      <span><Settings size={14} />设置</span>
    </div>
    <ArrowRight className="welcome-swipe-arrow" size={26} />
  </div>;
  if (step === "composer") return <div className="welcome-illustration welcome-input-example" aria-hidden="true">
    <div className="welcome-input-mic"><Mic size={21} /><i /><i /><i /></div>
    <div className="welcome-input-box"><span>输入消息</span><div><Plus size={18} /><ArrowUp size={18} /></div></div>
  </div>;
  if (step === "sync") return <div className="welcome-illustration welcome-devices" aria-hidden="true">
    <Laptop size={49} strokeWidth={1.4} />
    <span className="welcome-connection-line"><i /></span>
    <Smartphone size={35} strokeWidth={1.4} />
  </div>;
  const Icon = step === "ready" ? Check : quiet ? Moon : Bell;
  return <div className="welcome-illustration welcome-symbol" aria-hidden="true"><Icon size={40} strokeWidth={1.5} /></div>;
}

export function MobileWelcome({ focusDnd, onClose }: {
  focusDnd: FocusDndControls;
  onClose(destination?: SettingsSection): Promise<void>;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const [steps] = useState<Step[]>(() => ["navigation", "composer", "sync", ...(focusDnd.available ? ["focus" as const] : []), "ready"]);
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<"next" | "back">("next");
  const [choice, setChoice] = useState<boolean | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const step = steps[index];
  const quiet = choice ?? focusDnd.state?.enabled ?? false;

  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  useEffect(() => { heading.current?.focus({preventScroll:true}); }, [index]);

  async function perform(work: () => Promise<void>) {
    if (pending) return;
    setPending(true);
    setError("");
    try { await work(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "无法保存，请重试。"); }
    finally { setPending(false); }
  }

  function next() {
    void perform(async () => {
      if (step === "ready") { await onClose(); return; }
      if (step === "focus" && (choice !== undefined || focusDnd.state?.configured === false)) {
        await focusDnd.setEnabled(quiet);
      }
      setDirection("next");
      setIndex(index + 1);
    });
  }

  return <dialog ref={modal} className="mobile-welcome" aria-labelledby={headingId}
    onCancel={event => { event.preventDefault(); void perform(() => onClose()); }}>
    <header className="welcome-header">
      <span>NEXUS</span>
      {step !== "ready" && <button type="button" disabled={pending} onClick={() => void perform(() => onClose())}>跳过</button>}
    </header>
    <div className="welcome-progress" role="progressbar" aria-label="引导进度"
      aria-valuenow={index + 1} aria-valuemin={1} aria-valuemax={steps.length}>
      {steps.map((item, number) => <span key={item} data-reached={number <= index || undefined} />)}
    </div>
    <section className="welcome-content" key={step} data-direction={direction}>
      <WelcomeIllustration step={step} quiet={quiet} />
      <h1 ref={heading} id={headingId} tabIndex={-1}>{pageCopy[step].title}</h1>
      <p>{pageCopy[step].text}</p>
      {step === "focus" && <div className="welcome-notification-choices" role="group" aria-label="手机通知">
        <button type="button" aria-pressed={!quiet} disabled={pending} onClick={() => setChoice(false)}>保留通知</button>
        <button type="button" aria-pressed={quiet} disabled={pending} onClick={() => setChoice(true)}>同步免打扰</button>
      </div>}
      {step === "focus" && quiet && !focusDnd.state?.authorized && <small>继续后可在安卓系统里授权免打扰。</small>}
      {step === "ready" && <div className="welcome-setup-links">
        <button type="button" disabled={pending} onClick={() => void perform(() => onClose("model"))}>配置 AI 模型 <ChevronRight size={17} /></button>
        <button type="button" disabled={pending} onClick={() => void perform(() => onClose("sync"))}>连接电脑 <ChevronRight size={17} /></button>
      </div>}
    </section>
    {error && <p className="welcome-error" role="alert">{error}</p>}
    <footer className="welcome-footer">
      {index > 0 && <button className="welcome-back" type="button" disabled={pending} onClick={() => {
        setDirection("back");
        setError("");
        setIndex(index - 1);
      }}><ArrowLeft size={18} />上一步</button>}
      <button className="primary welcome-next" type="button" disabled={pending} onClick={next}>
        {step === "ready" ? "开始使用" : "继续"}<ArrowRight size={18} />
      </button>
    </footer>
  </dialog>;
}
