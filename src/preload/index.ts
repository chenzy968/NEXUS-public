import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { StudioView } from "../shared/bridge";
import type { LayoutTarget } from "../shared/layout";

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

if (process.argv.includes("--nexus-quick-capture")) {
  contextBridge.exposeInMainWorld("nexusQuickCapture", {
    snapshot: () => ipcRenderer.invoke("quick-capture:snapshot"),
    setPinned: (pinned: boolean) => ipcRenderer.invoke("quick-capture:set-pinned", pinned),
    hide: () => ipcRenderer.invoke("quick-capture:hide"),
    save: (text: string) => ipcRenderer.invoke("notes:capture", { text }),
  });
} else contextBridge.exposeInMainWorld("nexus", {
  sync:{snapshot:()=>ipcRenderer.invoke('sync:snapshot'),saveSettings:(input:unknown)=>ipcRenderer.invoke('sync:save-settings',input),createInvite:()=>ipcRenderer.invoke('sync:create-invite'),pair:(code:string)=>ipcRenderer.invoke('sync:pair',code),unpair:(id:string)=>ipcRenderer.invoke('sync:unpair',id),resolve:(input:unknown)=>ipcRenderer.invoke('sync:resolve',input),requestSync:()=>ipcRenderer.invoke('sync:request'),onState:(callback:()=>void)=>subscribe('sync:state',callback)},
  news: {
    load: () => ipcRenderer.invoke("news:load"),
    saveSettings: (input:unknown) => ipcRenderer.invoke("news:save-settings",input),
    search: (input:unknown={}) => ipcRenderer.invoke("news:search",input),
    summarize: (id:string) => ipcRenderer.invoke("news:summarize",id),
    openArticle: (input:unknown) => ipcRenderer.invoke("news:open-article",input),
  },
  platform: process.platform,
  hardware: {
    read: (options: unknown = {}) => ipcRenderer.invoke("hardware:read", options),
    isVisible: () => ipcRenderer.invoke("hardware:is-visible"),
    onVisibility: (callback: (visible: boolean) => void) => subscribe("hardware:visibility", callback)
  },
  focus: {
    snapshot: () => ipcRenderer.invoke("focus:snapshot"),
    command: (input: unknown) => ipcRenderer.invoke("focus:command", input),
    saveSettings: (input: unknown) => ipcRenderer.invoke("focus:save-settings", input),
  },
  apiManager: {
    snapshot: () => ipcRenderer.invoke("api-manager:snapshot"),
    savePolicy: (input: unknown) => ipcRenderer.invoke("api-manager:save-policy", input),
    test: (service: string) => ipcRenderer.invoke("api-manager:test", service),
    clearHistory: () => ipcRenderer.invoke("api-manager:clear-history"),
    updatePlugin: (input: unknown) => ipcRenderer.invoke("api-manager:update-plugin", input),
  },
  help: { open: (topic: string) => ipcRenderer.invoke("help:open", topic) },
  appearance: { requestSetup: () => ipcRenderer.invoke("appearance:request-setup") as Promise<void> },
  layout: {
    load: (target: LayoutTarget = "island") => ipcRenderer.invoke("layout:load", target) as Promise<unknown | null>,
    save: (layout: unknown, target: LayoutTarget = "island") => ipcRenderer.invoke("layout:save", layout, target) as Promise<void>,
    onChanged: (callback: (layout: unknown, target: LayoutTarget) => void) =>
      subscribe<{layout:unknown;target:LayoutTarget}>("layout:changed", packet => callback(packet.layout,packet.target)),
    exportToFile: (layout: unknown, target: LayoutTarget = "island") =>
      ipcRenderer.invoke("layout:export", layout, target) as Promise<boolean>,
    importFromFile: (target: LayoutTarget = "island") =>
      ipcRenderer.invoke("layout:import", target) as Promise<unknown | null>
  },
  overlay: {
    snapshot: () => ipcRenderer.invoke("overlay:snapshot"),
    saveSettings: (patch: unknown) => ipcRenderer.invoke("overlay:save-settings", patch),
    present: (input: unknown) => ipcRenderer.invoke("overlay:present", input),
    moveAssistant: (left: number, commit: boolean) => ipcRenderer.send("overlay:move-assistant", left, commit),
    onState: (callback: (state: unknown) => void) => subscribe("overlay:state", callback),
    focus: () => ipcRenderer.invoke("overlay:focus") as Promise<void>,
    releaseFocus: () => ipcRenderer.invoke("overlay:release-focus") as Promise<void>,
    setPointerPassthrough: (ignore: boolean) => {
      ipcRenderer.send("overlay:pointer-passthrough", ignore);
    },
    openQuickCapture: () => ipcRenderer.invoke("overlay:open-quick-capture") as Promise<void>,
    promoteChat: (chat: unknown) => ipcRenderer.invoke("overlay:promote-chat", chat),
    onCollapse: (callback: () => void) => subscribe("overlay:collapse", callback)
  },
  studio: {
    editLayout: (target: LayoutTarget) => ipcRenderer.invoke("studio:edit-layout", target),
    applyLayout: (target: LayoutTarget) => ipcRenderer.invoke("studio:apply-layout", target),
    onEditLayout: (callback: (target: LayoutTarget) => void) => subscribe("studio:edit-layout", callback),
    onHiding: (callback: () => void) => subscribe("studio:hiding", callback),
    onShown: (callback: () => void) => subscribe("studio:shown", callback),
    show: (view?: StudioView) =>
      ipcRenderer.invoke("studio:show", view) as Promise<void>,
    hide: () => ipcRenderer.invoke("studio:hide") as Promise<void>,
    onNavigate: (callback: (view: StudioView) => void) =>
      subscribe("studio:navigate", callback)
  },
  notes: {
    getSource: () => ipcRenderer.invoke("notes:get-source") as Promise<unknown>,
    connectObsidian: () => ipcRenderer.invoke("notes:connect-obsidian") as Promise<unknown>,
    disconnectObsidian: () => ipcRenderer.invoke("notes:disconnect-obsidian") as Promise<unknown>,
    revealSource: () => ipcRenderer.invoke("notes:reveal-source") as Promise<void>,
    openInObsidian: (id: string) => ipcRenderer.invoke("notes:open-obsidian", id) as Promise<void>,
    capture: (input: unknown) => ipcRenderer.invoke("notes:capture", input) as Promise<unknown>,
    list: () => ipcRenderer.invoke("notes:list") as Promise<unknown>,
    search: (query: string) => ipcRenderer.invoke("notes:search", query) as Promise<unknown>,
    read: (id: string) => ipcRenderer.invoke("notes:read", id) as Promise<unknown>,
    save: (input: unknown) => ipcRenderer.invoke("notes:save", input) as Promise<unknown>,
    remove: (id: string) => ipcRenderer.invoke("notes:remove", id) as Promise<void>
  },
  schedule: {
    list: () => ipcRenderer.invoke("schedule:list") as Promise<unknown>,
    save: (input: unknown) => ipcRenderer.invoke("schedule:save", input) as Promise<unknown>,
    remove: (id: string) => ipcRenderer.invoke("schedule:remove", id) as Promise<void>
  },
  timetable: {
    load: () => ipcRenderer.invoke("timetable:load"),
    chooseFile: () => ipcRenderer.invoke("timetable:choose-file"),
    readFile: (file: File) => {
      const path = webUtils.getPathForFile(file);
      return path ? ipcRenderer.invoke("timetable:read-file", path) : Promise.resolve(null);
    },
    read: (data: Uint8Array, fileName: string) => ipcRenderer.invoke("timetable:read", data, fileName),
    importEvents: (events: unknown) => ipcRenderer.invoke("timetable:import", events),
    updateCourse: (input: unknown) => ipcRenderer.invoke("timetable:update-course", input)
  },
  ai: {
    getSettings: () => ipcRenderer.invoke("ai:get-settings") as Promise<unknown>,
    getExecutionMode: () => ipcRenderer.invoke("ai:get-execution-mode"),
    setExecutionMode: (mode: unknown) => ipcRenderer.invoke("ai:set-execution-mode", mode),
    saveSettings: (input: unknown) =>
      ipcRenderer.invoke("ai:save-settings", input) as Promise<unknown>,
    chat: (input: unknown) => ipcRenderer.invoke("ai:chat", input) as Promise<unknown>,
    followUp: (input: unknown) => ipcRenderer.invoke("ai:follow-up", input),
    applyProposal: (id: string) => ipcRenderer.invoke("ai:apply-proposal", id),
    takePromotedConversation: () => ipcRenderer.invoke("ai:take-promotion"),
    onPromotedChat: (callback: () => void) => subscribe("ai:promoted-chat", callback),
    conversations: () => ipcRenderer.invoke("ai:conversations"),
    conversation: (id: string, before?: number) => ipcRenderer.invoke("ai:conversation", id, before),
    onReply: (callback: (text: string) => void) => subscribe("ai:reply", callback)
  },
  recycleBin: {
    list: () => ipcRenderer.invoke("recycle-bin:list"),
    restore: (id: string) => ipcRenderer.invoke("recycle-bin:restore", id),
  },
  feishu: {
    snapshot: () => ipcRenderer.invoke("feishu:snapshot"),
    connect: (input: unknown) => ipcRenderer.invoke("feishu:connect", input),
    saveSync: (input: unknown) => ipcRenderer.invoke("feishu:save-sync", input),
    sync: () => ipcRenderer.invoke("feishu:sync"),
    openGuide: () => ipcRenderer.invoke("feishu:open-guide"),
  },
  voice: {
    getSettings: () => ipcRenderer.invoke("voice:get-settings"),
    saveSettings: (input: unknown) => ipcRenderer.invoke("voice:save-settings", input),
    authorize: () => ipcRenderer.invoke("voice:authorize"),
    transcribe: (audio: Uint8Array) => ipcRenderer.invoke("voice:transcribe", audio),
    getShortcut: () => ipcRenderer.invoke("voice:get-shortcut"),
    saveShortcut: (input: unknown) => ipcRenderer.invoke("voice:save-shortcut", input),
    captureShortcut: (active: boolean) => ipcRenderer.invoke("voice:capture-shortcut", active),
    consumeShortcut: () => ipcRenderer.invoke("voice:consume-shortcut"),
    onShortcut: (callback: () => void) => subscribe("voice:shortcut", callback),
  },
  profileQuestionnaire: {
    load: () => ipcRenderer.invoke("profile-questionnaire:load"),
    saveDraft: (input: unknown) => ipcRenderer.invoke("profile-questionnaire:save-draft", input),
    publish: (input: unknown) => ipcRenderer.invoke("profile-questionnaire:publish", input)
  },
  knowledge: {
    record: (id:unknown) => ipcRenderer.invoke("knowledge:record",id),
    editRecord: (input:unknown) => ipcRenderer.invoke("knowledge:edit-record",input),
    deleteRecord: (id:unknown) => ipcRenderer.invoke("knowledge:delete-record",id),
    pickSources: (kind: unknown) => ipcRenderer.invoke("knowledge:pick-sources", kind),
    analyzeImport: (input: unknown) => ipcRenderer.invoke("knowledge:analyze-import", input),
    importProgress: (token: unknown) => ipcRenderer.invoke("knowledge:import-progress", token),
    cancelImport: (token: unknown) => ipcRenderer.invoke("knowledge:cancel-import", token),
    publishImport: (input: unknown) => ipcRenderer.invoke("knowledge:publish-import", input),
    understanding: (id: unknown) => ipcRenderer.invoke("knowledge:understanding", id),
    editUnderstanding: (input: unknown) => ipcRenderer.invoke("knowledge:edit-understanding", input),
    deleteUnderstanding: (id: unknown) => ipcRenderer.invoke("knowledge:delete-understanding", id),
    openSource: (id: unknown) => ipcRenderer.invoke("knowledge:open-source", id),
    graph: () => ipcRenderer.invoke("knowledge:graph"),
    update: (input: unknown) => ipcRenderer.invoke("knowledge:update", input),
    getEmbeddingSettings: () => ipcRenderer.invoke("knowledge:get-embedding-settings"),
    saveEmbeddingSettings: (input: unknown) => ipcRenderer.invoke("knowledge:save-embedding-settings", input)
  },
  forge: {
    list: () => ipcRenderer.invoke("forge:list") as Promise<unknown>,
    install: (plugin: unknown) => ipcRenderer.invoke("forge:install", plugin) as Promise<unknown>,
    uninstall: (pluginId: string) =>
      ipcRenderer.invoke("forge:uninstall", pluginId) as Promise<void>,
    generate: (input: unknown) =>
      ipcRenderer.invoke("forge:generate", input) as Promise<unknown>,
    getConnection: (pluginId: string) =>
      ipcRenderer.invoke("forge:get-connection", pluginId) as Promise<unknown>,
    saveConnection: (pluginId: string, input: unknown) =>
      ipcRenderer.invoke("forge:save-connection", pluginId, input) as Promise<unknown>,
    fetchWidget: (pluginId: string, widgetId: string) =>
      ipcRenderer.invoke("forge:fetch-widget", pluginId, widgetId) as Promise<unknown>,
    reveal: (pluginId: string) =>
      ipcRenderer.invoke("forge:reveal", pluginId) as Promise<void>
  },
  data: {
    onChanged: (
      callback: (
        kind:
          | "notes"
          | "schedule"
          | "ai"
          | "focus"
          | "forge"
      ) => void
    ) =>
      subscribe("data:changed", callback)
  }
});

if(process.argv.includes('--nexus-sync-agent'))contextBridge.exposeInMainWorld('nexusSyncAgent',{
  settings:()=>ipcRenderer.invoke('sync-agent:settings'),invites:()=>ipcRenderer.invoke('sync-agent:invites'),trust:(peer:unknown)=>ipcRenderer.invoke('sync-agent:trust',peer),records:()=>ipcRenderer.invoke('sync-agent:records'),receive:(records:unknown[])=>ipcRenderer.invoke('sync-agent:receive',records),report:(status:unknown)=>ipcRenderer.invoke('sync-agent:report',status),onCommand:(callback:(value:unknown)=>void)=>subscribe('sync-agent:command',callback),
  onChange: (callback: () => void) => subscribe('data:changed', kind => { if (kind !== 'focus') callback(); }),
  focusLease: () => ipcRenderer.invoke('sync-agent:focus-lease'),
  chatCursor: (peer: string) => ipcRenderer.invoke('sync-agent:chat-cursor', peer),
  receiveChats: (peer: string, after: number, turns: unknown) => ipcRenderer.invoke('sync-agent:receive-chats', peer, after, turns),
  onFocusChange: (callback: () => void) => subscribe('data:changed', kind => { if (kind === 'focus') callback(); })
});
