import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode
} from "react";
import type {
  AiChatInput,
  AiChatResult,
  AiSettings,
  AiSettingsInput,
  NoteDocument,
  NoteInput,
  NoteSummary,
  NotesSource,
  ScheduleEvent,
  ScheduleEventInput
} from "../../shared/domain";
import type { ForgePlugin } from "../../shared/forge";
import type { DataChangeKind } from "../../shared/bridge";

interface NexusDataContextValue {
  schedule: ScheduleEvent[];
  scheduleReady: boolean;
  notes: NoteSummary[];
  aiSettings: AiSettings | null;
  forgePlugins: ForgePlugin[];
  notesSource: NotesSource | null;
  loading: boolean;
  lastAiReply: string | null;
  refreshSchedule: () => Promise<void>;
  refreshNotes: () => Promise<void>;
  refreshAiSettings: () => Promise<void>;
  refreshForgePlugins: () => Promise<void>;
  refreshNotesSource: () => Promise<void>;
  readNote: (id: string) => Promise<NoteDocument | null>;
  saveNote: (input: NoteInput) => Promise<NoteDocument>;
  deleteNote: (id: string) => Promise<void>;
  connectObsidian: () => Promise<NotesSource | null>;
  disconnectObsidian: () => Promise<NotesSource>;
  revealNotesSource: () => Promise<void>;
  openNoteInObsidian: (id: string) => Promise<void>;
  saveEvent: (input: ScheduleEventInput) => Promise<ScheduleEvent>;
  deleteEvent: (id: string) => Promise<void>;
  saveAiSettings: (input: AiSettingsInput) => Promise<AiSettings>;
  chatWithAi: (input: AiChatInput) => Promise<AiChatResult>;
}

const NexusDataContext = createContext<NexusDataContextValue | null>(null);

export function NexusDataProvider({ children }: { children: ReactNode }) {
  const [schedule, setSchedule] = useState<ScheduleEvent[]>([]);
  const [scheduleReady, setScheduleReady] = useState(false);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null);
  const [forgePlugins, setForgePlugins] = useState<ForgePlugin[]>([]);
  const [notesSource, setNotesSource] = useState<NotesSource | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastAiReply, setLastAiReply] = useState<string | null>(null);

  const refreshSchedule = useCallback(async () => {
    try {
      if (!window.nexus?.schedule) return;
      const next = await window.nexus.schedule.list();
      setSchedule(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    } finally {
      setScheduleReady(true);
    }
  }, []);

  const refreshNotes = useCallback(async () => {
    if (!window.nexus?.notes) return;
    const next = await window.nexus.notes.list();
    setNotes(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
  }, []);

  const refreshAiSettings = useCallback(async () => {
    if (!window.nexus?.ai) return;
    setAiSettings(await window.nexus.ai.getSettings());
  }, []);

  const refreshForgePlugins = useCallback(async () => {
    if (!window.nexus?.forge) return;
    setForgePlugins(await window.nexus.forge.list());
  }, []);

  const refreshNotesSource = useCallback(async () => {
    if (!window.nexus?.notes) return;
    setNotesSource(await window.nexus.notes.getSource());
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([
      refreshSchedule(),
      refreshNotes(),
      refreshAiSettings(),
      refreshForgePlugins(),
      refreshNotesSource()
    ])
      .then(results => {
        for (const result of results) if (result.status === "rejected") console.warn("Unable to load NEXUS data", result.reason);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    // App edits and phone sync already publish changes. Only external Markdown
    // edits need a periodic check, and hidden windows do not need that scan.
    const notesInterval = window.setInterval(() => {
      if (!document.hidden) void refreshNotes().catch(console.warn);
    }, 30_000);
    const onVisible = () => {
      if (document.hidden) return;
      void Promise.allSettled([refreshSchedule(), refreshNotes()]);
    };
    document.addEventListener("visibilitychange", onVisible);
    const unsubscribe = window.nexus?.data.onChanged((kind: DataChangeKind) => {
      if (kind === "notes") {
        void refreshNotes();
        void refreshNotesSource();
      }
      if (kind === "schedule") void refreshSchedule();
      if (kind === "ai") void refreshAiSettings();
      if (kind === "forge") void refreshForgePlugins();
    });
    const unsubscribeAiReply = window.nexus?.ai.onReply((text) => setLastAiReply(text));

    return () => {
      cancelled = true;
      window.clearInterval(notesInterval);
      document.removeEventListener("visibilitychange", onVisible);
      unsubscribe?.();
      unsubscribeAiReply?.();
    };
  }, [
    refreshAiSettings,
    refreshForgePlugins,
    refreshNotes,
    refreshNotesSource,
    refreshSchedule
  ]);

  const readNote = useCallback(async (id: string) => {
    return window.nexus?.notes.read(id) ?? null;
  }, []);

  const saveNote = useCallback(
    async (input: NoteInput) => {
      if (!window.nexus?.notes) throw new Error("Notes service unavailable");
      const saved = await window.nexus.notes.save(input);
      await refreshNotes();
      return saved;
    },
    [refreshNotes]
  );

  const deleteNote = useCallback(
    async (id: string) => {
      await window.nexus?.notes.remove(id);
      await refreshNotes();
    },
    [refreshNotes]
  );

  const connectObsidian = useCallback(async () => {
    const source = await window.nexus?.notes.connectObsidian();
    if (!source) return null;
    setNotesSource(source);
    await refreshNotes();
    return source;
  }, [refreshNotes]);

  const disconnectObsidian = useCallback(async () => {
    if (!window.nexus?.notes) throw new Error("Notes service unavailable");
    const source = await window.nexus.notes.disconnectObsidian();
    setNotesSource(source);
    await refreshNotes();
    return source;
  }, [refreshNotes]);

  const revealNotesSource = useCallback(async () => {
    await window.nexus?.notes.revealSource();
  }, []);

  const openNoteInObsidian = useCallback(async (id: string) => {
    await window.nexus?.notes.openInObsidian(id);
  }, []);

  const saveEvent = useCallback(
    async (input: ScheduleEventInput) => {
      if (!window.nexus?.schedule) throw new Error("Schedule service unavailable");
      const event = await window.nexus.schedule.save(input);
      await refreshSchedule();
      return event;
    },
    [refreshSchedule]
  );

  const deleteEvent = useCallback(
    async (id: string) => {
      await window.nexus?.schedule.remove(id);
      await refreshSchedule();
    },
    [refreshSchedule]
  );

  const saveSettings = useCallback(
    async (input: AiSettingsInput) => {
      if (!window.nexus?.ai) throw new Error("AI service unavailable");
      const settings = await window.nexus.ai.saveSettings(input);
      setAiSettings(settings);
      return settings;
    },
    []
  );

  const chat = useCallback(async (input: AiChatInput) => {
    if (!window.nexus?.ai) {
      return { ok: false, error: "AI service unavailable" } satisfies AiChatResult;
    }
    const result = await window.nexus.ai.chat(input);
    if (result.ok && result.text) setLastAiReply(result.text);
    return result;
  }, []);

  return (
    <NexusDataContext.Provider
      value={{
        schedule,
        scheduleReady,
        notes,
        aiSettings,
        forgePlugins,
        notesSource,
        loading,
        lastAiReply,
        refreshSchedule,
        refreshNotes,
        refreshAiSettings,
        refreshForgePlugins,
        refreshNotesSource,
        readNote,
        saveNote,
        deleteNote,
        connectObsidian,
        disconnectObsidian,
        revealNotesSource,
        openNoteInObsidian,
        saveEvent,
        deleteEvent,
        saveAiSettings: saveSettings,
        chatWithAi: chat
      }}
    >
      {children}
    </NexusDataContext.Provider>
  );
}

export function useNexusData(): NexusDataContextValue {
  const value = useContext(NexusDataContext);
  if (!value) throw new Error("NexusDataProvider is missing");
  return value;
}
