import type { ConversationHistory, ConversationSummary } from "./conversation-memory";
import type {
  AiChatInput,
  PromotedChat,
  AiChatResult,
  AiFollowUpInput,
  AiSettings,
  AiSettingsInput,
  NoteDocument,
  NoteCaptureInput,
  NoteInput,
  NoteSummary,
  NotesSource,
  ScheduleEvent,
  ScheduleEventInput
} from "./domain";
import type {
  ForgeConnection,
  ForgeConnectionInput,
  ForgeFetchResult,
  ForgeGenerationInput,
  ForgeGenerationResult,
  ForgePlugin
} from "./forge";
import type { TimetableWorkbook, TimetableCourseUpdate, TimetableCourseUpdateResult } from "./timetable";
import type { VoiceSettings, VoiceSettingsInput } from "./voice";
import type { EmbeddingSettings, EmbeddingSettingsInput, KnowledgeGraph } from "./knowledge";
import type { ProfileDraft, ProfilePublishInput, ProfilePublishResult, ProfileQuestionnaireState } from "./profile-questionnaire";
import type { ApiManagerSnapshot, ApiPolicy, ApiTestResult } from "./api-management";
import type { FeishuConnectInput, FeishuSnapshot, FeishuSyncSettings } from "./feishu";
import type { FocusCommand, FocusSettings, FocusSnapshot } from "./focus";
import type { ImportBatch, ImportPreview, ImportProgress, UnderstandingDetail } from "./knowledge-import";
import type { KnowledgeRecord } from "./knowledge-records";
import type { HardwareSnapshot } from "./hardware";
import type { OverlayPatch, OverlayPresentation, OverlaySnapshot } from "./overlay";
import type { LayoutTarget } from "./layout";
import type { AssistantExecutionMode } from "./assistant-execution";
import type { RecycleItem } from "./recycle-bin";

export type StudioView =
  | "layout"
  | "notes"
  | "schedule"
  | "ai"
  | "knowledge"
  | "api"
  | "focus";
export function parseStudioView(value: unknown): StudioView | null {
  if (value === "timetable") return "schedule";
  if (value === "forge") return "ai";
  return value === "layout" || value === "notes" || value === "schedule" || value === "ai" || value === "knowledge" || value === "api" || value === "focus" ? value : null;
}
export type DataChangeKind =
  | "notes"
  | "schedule"
  | "ai"
  | "focus"
  | "forge";

export interface NexusBridge {
  sync: {
    snapshot():Promise<import('./peer-desktop').DesktopSyncSnapshot>;
    saveSettings(input:{enabled:boolean;deviceName:string;transport?:import('./replica').PeerSettings['transport'];tailnet?:import('./replica').PeerSettings['tailnet'];signaling:import('./replica').PeerSettings['signaling'];turn:{urls:string[];username:string;credential?:string;clearCredential?:boolean}}):Promise<void>;
    createInvite():Promise<string>;
    pair(code:string):Promise<void>;
    unpair(id:string):Promise<void>;
    resolve(input:{key:string;choice:'local'|'remote'}):Promise<void>;
    requestSync():Promise<void>;
    onState(callback:()=>void):()=>void;
  };
  news: {
    load(): Promise<import("./news").NewsState>;
    saveSettings(input: import("./news").NewsSettings & {apiKey?:string;clearApiKey?:boolean}): Promise<import("./news").NewsSettingsView>;
    search(input?: {industry?:string;days?:1|3|7;refresh?:boolean}): Promise<import("./news").NewsResult>;
    summarize(id:string): Promise<import("./news").NewsResult>;
    openArticle(input:{resultId:string;articleId:string}): Promise<void>;
  };
  platform: NodeJS.Platform;
  hardware: {
    read(options?: { gpu?: boolean; sensors?: boolean; refresh?: boolean }): Promise<HardwareSnapshot>;
    isVisible(): Promise<boolean>;
    onVisibility(callback: (visible: boolean) => void): () => void;
  };
  focus: {
    snapshot(): Promise<FocusSnapshot>;
    command(input: FocusCommand): Promise<FocusSnapshot>;
    saveSettings(input: FocusSettings): Promise<FocusSnapshot>;
  };
  apiManager: {
    snapshot(): Promise<ApiManagerSnapshot>;
    savePolicy(input: ApiPolicy): Promise<ApiPolicy>;
    test(service: "chat" | "voice" | "embedding"): Promise<ApiTestResult>;
    clearHistory(): Promise<void>;
    updatePlugin(input: { pluginId: string; enabled?: boolean; clearApiKey?: boolean }): Promise<void>;
  };
  help: { open(topic: "openless" | "deepseek" | "whisper" | "aliyun" | "ipip"): Promise<void> };
  appearance: { requestSetup(): Promise<void> };
  layout: {
    load(target?: LayoutTarget): Promise<unknown | null>;
    save(layout: unknown, target?: LayoutTarget): Promise<void>;
    onChanged(callback: (layout: unknown, target: LayoutTarget) => void): () => void;
    exportToFile(layout: unknown, target?: LayoutTarget): Promise<boolean>;
    importFromFile(target?: LayoutTarget): Promise<unknown | null>;
  };
  overlay: {
    snapshot(): Promise<OverlaySnapshot>;
    saveSettings(patch: OverlayPatch): Promise<OverlaySnapshot>;
    present(input: OverlayPresentation): Promise<OverlaySnapshot>;
    moveAssistant(left: number, commit: boolean): void;
    onState(callback: (state: OverlaySnapshot) => void): () => void;
    focus(): Promise<void>;
    releaseFocus(): Promise<void>;
    setPointerPassthrough(ignore: boolean): void;
    openQuickCapture(): Promise<void>;
    promoteChat(chat: PromotedChat): Promise<void>;
    onCollapse(callback: () => void): () => void;
  };
  studio: {
    editLayout(target: LayoutTarget): Promise<void>;
    applyLayout(target: LayoutTarget): Promise<void>;
    onEditLayout(callback: (target: LayoutTarget) => void): () => void;
    onHiding(callback: () => void): () => void;
    onShown(callback: () => void): () => void;
    show(view?: StudioView): Promise<void>;
    hide(): Promise<void>;
    onNavigate(callback: (view: StudioView) => void): () => void;
  };
  notes: {
    getSource(): Promise<NotesSource>;
    connectObsidian(): Promise<NotesSource | null>;
    disconnectObsidian(): Promise<NotesSource>;
    revealSource(): Promise<void>;
    openInObsidian(id: string): Promise<void>;
    capture(input: NoteCaptureInput): Promise<NoteDocument>;
    list(): Promise<NoteSummary[]>;
    search(query: string): Promise<NoteDocument[]>;
    read(id: string): Promise<NoteDocument | null>;
    save(input: NoteInput): Promise<NoteDocument>;
    remove(id: string): Promise<void>;
  };
  schedule: {
    list(): Promise<ScheduleEvent[]>;
    save(input: ScheduleEventInput): Promise<ScheduleEvent>;
    remove(id: string): Promise<void>;
  };
  feishu: {
    snapshot(): Promise<FeishuSnapshot>;
    connect(input: FeishuConnectInput): Promise<FeishuSnapshot>;
    saveSync(input: FeishuSyncSettings): Promise<FeishuSnapshot>;
    sync(): Promise<FeishuSnapshot>;
    openGuide(): Promise<void>;
  };
  timetable: {
    load(): Promise<TimetableWorkbook | null>;
    chooseFile(): Promise<TimetableWorkbook | null>;
    readFile(file: File): Promise<TimetableWorkbook | null>;
    read(data: Uint8Array, fileName: string): Promise<TimetableWorkbook>;
    importEvents(events: ScheduleEventInput[]): Promise<{ imported: number; skipped: number }>;
    updateCourse(input: TimetableCourseUpdate): Promise<TimetableCourseUpdateResult>;
  };
  ai: {
    getSettings(): Promise<AiSettings>;
    getExecutionMode(): Promise<AssistantExecutionMode | null>;
    setExecutionMode(mode: AssistantExecutionMode): Promise<AssistantExecutionMode>;
    saveSettings(input: AiSettingsInput): Promise<AiSettings>;
    chat(input: AiChatInput): Promise<AiChatResult>;
    followUp(input: AiFollowUpInput): Promise<AiChatResult>;
    applyProposal(id: string): Promise<AiChatResult>;
    takePromotedConversation(): Promise<string | undefined>;
    onPromotedChat(callback: () => void): () => void;
    conversations(): Promise<ConversationSummary[]>;
    conversation(id: string, before?: number): Promise<ConversationHistory>;
    onReply(callback: (text: string) => void): () => void;
  };
  recycleBin: {
    list(): Promise<RecycleItem[]>;
    restore(id: string): Promise<RecycleItem[]>;
  };
  voice: {
    getSettings(): Promise<VoiceSettings>;
    saveSettings(input: VoiceSettingsInput): Promise<VoiceSettings>;
    authorize(): Promise<void>;
    transcribe(audio: Uint8Array): Promise<{ text: string }>;
    getShortcut(): Promise<import("./voice-shortcut").VoiceShortcutState>;
    saveShortcut(input: import("./voice-shortcut").VoiceShortcutInput): Promise<import("./voice-shortcut").VoiceShortcutState>;
    captureShortcut(active: boolean): Promise<void>;
    consumeShortcut(): Promise<boolean>;
    onShortcut(callback: () => void): () => void;
  };
  knowledge: {
    record(id: string): Promise<KnowledgeRecord | null>;
    editRecord(input: {id:string;title:string;content:string}): Promise<void>;
    deleteRecord(id: string): Promise<void>;
    pickSources(kind: "files" | "vault" | "current"): Promise<ImportBatch | null>;
    analyzeImport(input: { token: string; ids: string[] }): Promise<ImportPreview>;
    importProgress(token: string): Promise<ImportProgress>;
    cancelImport(token: string): Promise<void>;
    publishImport(input: { token: string; entries: { id: string; title: string; understanding: string }[] }): Promise<{ saved: number }>;
    understanding(id: string): Promise<UnderstandingDetail | null>;
    editUnderstanding(input: { id: string; title: string; understanding: string }): Promise<void>;
    deleteUnderstanding(id: string): Promise<void>;
    openSource(id: string): Promise<void>;
    graph(): Promise<KnowledgeGraph>;
    update(input: { id: string; importance?: number; personal?: boolean; resetMentions?: boolean }): Promise<KnowledgeGraph>;
    getEmbeddingSettings(): Promise<EmbeddingSettings>;
    saveEmbeddingSettings(input: EmbeddingSettingsInput): Promise<EmbeddingSettings>;
  };
  profileQuestionnaire: {
    load(): Promise<ProfileQuestionnaireState>;
    saveDraft(input: { sourceKey: string; draft: ProfileDraft }): Promise<void>;
    publish(input: ProfilePublishInput): Promise<ProfilePublishResult>;
  };
  forge: {
    list(): Promise<ForgePlugin[]>;
    install(plugin: ForgePlugin): Promise<ForgePlugin>;
    uninstall(pluginId: string): Promise<void>;
    generate(input: ForgeGenerationInput): Promise<ForgeGenerationResult>;
    getConnection(pluginId: string): Promise<ForgeConnection>;
    saveConnection(
      pluginId: string,
      input: ForgeConnectionInput
    ): Promise<ForgeConnection>;
    fetchWidget(pluginId: string, widgetId: string): Promise<ForgeFetchResult>;
    reveal(pluginId: string): Promise<void>;
  };
  data: {
    onChanged(callback: (kind: DataChangeKind) => void): () => void;
  };
}

declare global {
  interface Window {
    nexus?: NexusBridge;
    nexusQuickCapture?: {
      snapshot(): Promise<{ pinned: boolean; vaultName?: string }>;
      setPinned(pinned: boolean): Promise<boolean>;
      hide(): Promise<void>;
      save(text: string): Promise<NoteDocument>;
    };
  }
}
