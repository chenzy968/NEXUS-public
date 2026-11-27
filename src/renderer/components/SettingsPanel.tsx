import { ArrowLeft, ChevronRight, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ThemeButton } from "../lib/ThemeContext";
import { setKnowledgeFocusDays, useKnowledgeFocusDays } from "../lib/knowledge-focus";
import "./settings.css";
import { DesktopOverlaySettings } from "./DesktopOverlaySettings";
import type { VoiceShortcutInput, VoiceShortcutState } from "../../shared/voice-shortcut";
import type { LayoutTarget } from "../../shared/layout";
import type { AssistantExecutionMode } from "../../shared/assistant-execution";
import { AssistantExecutionChoices, executionLabels } from "./AssistantExecutionSettings";
import { RecycleBinSettings } from "./RecycleBinSettings";

const ForgeView = lazy(() => import("../plugins/forge/ForgeView").then(module => ({ default: module.ForgeView })));
const ApiManagerView = lazy(() => import("../plugins/api-manager/ApiManagerView").then(module => ({ default: module.ApiManagerView })));
const NewsSettingsPanel = lazy(() => import("../plugins/ai/NewsSettingsPanel").then(module => ({ default: module.NewsSettingsPanel })));
const VoiceShortcutForm = lazy(() => import("./VoiceShortcutForm").then(module => ({ default: module.VoiceShortcutForm })));
const FeishuSettings = lazy(() => import("./FeishuSettings").then(module => ({ default: module.FeishuSettings })));

const titles = { general: "设置", execution: "助手执行方式", recycle: "回收站", plugins: "插件", api: "API 管理", news: "新闻检索", voice: "语音快捷键", feishu: "飞书工作群" };
export type SettingsPage = keyof typeof titles;

export function SettingsPanel({
  page,
  voiceShortcut,
  onSaveVoiceShortcut,
  onOpenVoiceGuide,
  executionMode,
  onSaveExecutionMode,
  notice,
  onPageChange,
  onClose,
  onEditLayout,
  onOpenProfile,
  onOpenSync,
  onPlaceWidget,
}: {
  page: SettingsPage;
  voiceShortcut: VoiceShortcutState | null;
  onSaveVoiceShortcut(input: VoiceShortcutInput): Promise<void>;
  onOpenVoiceGuide(): void;
  executionMode: AssistantExecutionMode | null | undefined;
  onSaveExecutionMode(mode: AssistantExecutionMode): Promise<void>;
  notice: string | null;
  onPageChange(page: SettingsPage): void;
  onClose(): void;
  onEditLayout(target: LayoutTarget): void;
  onOpenProfile(): void;
  onOpenSync(): void;
  onPlaceWidget(widgetId: string): boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const focusDays = useKnowledgeFocusDays();
  const [focusDraft, setFocusDraft] = useState<string | null>(null);
  const wide = page === "plugins" || page === "api";
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`app-settings-panel${wide ? " app-settings-panel--wide" : ""}`}
      aria-labelledby="app-settings-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <div className="app-settings-title-row">
          {page !== "general" && <button type="button" className="icon-button" aria-label="返回设置" onClick={() => onPageChange("general")}>
            <ArrowLeft size={17} />
          </button>}
          <h2 id="app-settings-title">{titles[page]}</h2>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="关闭软件设置"
          onClick={onClose}
        >
          <X size={17} />
        </button>
      </header>
      {notice && <p className="form-error" role="status">{notice}</p>}
      {page !== "general" ? (
        <div className="app-settings-detail">
          <Suspense fallback={<p role="status">正在打开…</p>}>
            {page === "plugins" ? <ForgeView embedded onPlaceWidget={onPlaceWidget} />
              : page === "api" ? <ApiManagerView embedded />
              : page === "news" ? <NewsSettingsPanel />
              : page === "feishu" ? <FeishuSettings />
              : page === "execution" ? <AssistantExecutionChoices mode={executionMode} onSave={onSaveExecutionMode} />
              : page === "recycle" ? <RecycleBinSettings />
              : voiceShortcut ? <VoiceShortcutForm state={voiceShortcut} onSave={onSaveVoiceShortcut} onOpenGuide={onOpenVoiceGuide} />
              : <p role="status">正在读取…</p>}
          </Suspense>
        </div>
      ) : <>
      <section>
        <h3>助手</h3>
        <button type="button" className="app-settings-profile" onClick={() => onPageChange("execution")}>
          <span>助手执行方式<small>{executionMode ? executionLabels[executionMode] : "待选择"}</small></span><ChevronRight size={17} />
        </button>
        <button type="button" className="app-settings-profile" onClick={() => onPageChange("voice")}>
          <span>语音快捷键<small>{voiceShortcut?.accelerator ?? "未设置"}</small></span>
          <ChevronRight size={17} />
        </button>
        <button type="button" className="app-settings-profile" onClick={() => onPageChange("plugins")}>
          <span>插件<small>生成、安装与管理组件</small></span>
          <ChevronRight size={17} />
        </button>
        <button type="button" className="app-settings-profile" onClick={() => onPageChange("news")}>
          <span>新闻检索<small>默认行业、时间范围和来源</small></span>
          <ChevronRight size={17} />
        </button>
      </section>
      <section>
        <h3>个人偏好</h3>
        <button
          type="button"
          className="app-settings-profile"
          aria-label="打开了解我"
          onClick={onOpenProfile}
        >
          <span>
            了解我<small>补充偏好或已有的人格结果</small>
          </span>
          <ChevronRight size={17} />
        </button>
      </section>
      <section>
        <h3>知识图谱</h3>
        <label className="app-settings-row">
          <span>日期聚焦范围</span>
          <span className="app-settings-focus-days">
            前后
            <input type="number" aria-label="日期聚焦范围" min={1} max={3650} step={1}
              value={focusDraft ?? focusDays} onChange={event => {
                const value = event.target.value;
                setFocusDraft(value);
                setKnowledgeFocusDays(Number(value));
              }} onBlur={() => setFocusDraft(null)} />
            天
          </span>
        </label>
      </section>
      <section>
        <h3>桌面助手</h3>
        <DesktopOverlaySettings onTry={() => { onClose(); void window.nexus?.studio.hide(); }} onEdit={onEditLayout} />
      </section>
      <section>
        <h3>外观</h3>
        <div className="app-settings-row">
          <span>默认字体</span>
          <strong>微软雅黑</strong>
        </div>
        <div className="app-settings-row">
          <span>主题色</span>
          <ThemeButton />
        </div>
      </section>
      <section>
        <h3>数据</h3>
        <button type="button" className="app-settings-profile" onClick={() => onPageChange("recycle")}><span>回收站</span><ChevronRight size={17} /></button>
      </section>
      <section>
        <h3>连接</h3>
        <button type="button" className="app-settings-profile" onClick={() => onPageChange("feishu")}>
          <span>飞书工作群<small>把指定群里的工作安排加入日程</small></span>
          <ChevronRight size={17} />
        </button>
        <button type="button" className="app-settings-profile" onClick={onOpenSync}><span>手机同步<small>课表、日程、笔记与记忆</small></span><ChevronRight size={17}/></button>
        <button type="button" className="app-settings-profile" onClick={() => onPageChange("api")}>
          <span>API 管理<small>服务、密钥与调用记录</small></span>
          <ChevronRight size={17} />
        </button>
      </section>
      <footer>
        <button
          type="button"
          className="plugin-primary-button"
          onClick={onClose}
        >
          完成
        </button>
      </footer>
      </>}
    </dialog>
  );
}
