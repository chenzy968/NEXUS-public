import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import { App as NativeApp } from "@capacitor/app";
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { PeerSync, type PeerSyncStatus } from "../../src/shared/peer-sync";
import { createMobileTailnet } from "./tailnet";
import { useFocusDnd } from "./focus-dnd";
import { MobileWelcome } from "./MobileWelcome";
import type { PeerInvite } from "../../src/shared/replica";
import { mobileStore } from "./store";
import { Notes } from "./Notes";
import { Schedule } from "./Schedule";
import { Assistant, Memories } from "./Assistant";
import type { MobilePage } from "../../src/shared/mobile-assistant";
import { Settings, type SettingsSection } from "./Settings";
import { MobileDrawer, useDrawerSwipe } from "./MobileDrawer";
import { NoticeContext } from "./ui";
import "./style.css";
function App() {
  const state = useSyncExternalStore(
      mobileStore.subscribe,
      mobileStore.snapshot,
    ),
    [tab, setTab] = useState<MobilePage>("ai"),
    [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(null),
    [settings, setSettings] = useState<SettingsSection | null>(null),
    [drawerOpen, setDrawerOpen] = useState(false),
    [deferWelcome, setDeferWelcome] = useState(false),
    [replayWelcome, setReplayWelcome] = useState(false),
    [notice, setNotice] = useState(""),
    [status, setStatus] = useState<PeerSyncStatus>({
      state: "off",
      message: "同步未开启",
      peers: [],
    });
  const engine = useRef<PeerSync | null>(null),
    invites = useRef(new Map<string, PeerInvite>()),
    restartChain = useRef(Promise.resolve());
  const focusDnd = useFocusDnd();
  const showWelcome = state.loaded && !state.error && (replayWelcome || (state.welcomePending && !deferWelcome));
  const drawer = useDrawerSwipe(drawerOpen, !settings && !showWelcome, setDrawerOpen);
  const drawerButton = useRef<HTMLButtonElement>(null);
  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    requestAnimationFrame(() => drawerButton.current?.focus({preventScroll:true}));
  }, []);
  const showIncomingComposer = useCallback(() => {
    setSettings(null);
    setDrawerOpen(false);
    setDeferWelcome(true);
    setReplayWelcome(false);
    setTab("ai");
  }, []);

  async function closeWelcome(destination?: SettingsSection) {
    await mobileStore.completeWelcome();
    setReplayWelcome(false);
    if (destination || replayWelcome) setSettings(destination ?? "top");
  }
  const restart = () => {
    const work = restartChain.current.then(async () => {
      engine.current?.stop();
      const sync = new PeerSync(
        {
          settings: () => mobileStore.peerSettings(),
          invites: async () => [...invites.current.values()],
          trust: async (peer) => {
            await mobileStore.trust(peer);
            invites.current.delete(peer.secret);
          },
          records: async () => mobileStore.snapshot().records,
          chatTurns: mobileStore.chatTurns,
          receive: (records) => mobileStore.receive(records),
          onChange: (callback) => mobileStore.onDataChange(callback),
          receiveFocus: focusDnd.available ? focusDnd.receive : undefined,
        },
        setStatus,
        createMobileTailnet,
      );
      engine.current = sync;
      await sync.start();
    });
    restartChain.current = work.catch(() => undefined);
    return work;
  };
  useEffect(() => {
    void mobileStore.load();
  }, []);
  useEffect(() => {
    if (!state.loaded || state.error) return;
    void restart().catch((error) => setNotice(String(error)));
    const resume = () => {
      if (document.visibilityState === "visible") {
        void mobileStore.expire();
        void engine.current?.sync();
        focusDnd.renew();
      }
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    const timer = setInterval(
      () => void mobileStore.expire().catch(() => undefined),
      30000,
    );
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      engine.current?.stop();
    };
  }, [state.loaded]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let gone = false;
    const handles: PluginListenerHandle[] = [];
    void NativeApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) {
        void mobileStore.expire();
        void engine.current?.sync();
        focusDnd.renew();
      }
    }).then((handle) => {
      if (gone) void handle.remove();
      else handles.push(handle);
    });
    void NativeApp.addListener("backButton", () => {
      const dialogs = [...document.querySelectorAll("dialog[open]")];
      if (dialogs.length) {
        dialogs
          .at(-1)!
          .dispatchEvent(new Event("cancel", { cancelable: true }));
        return;
      }
      if (drawerOpen) { closeDrawer(); return; }
      if (!window.dispatchEvent(new Event("nexus-close-transient", {cancelable:true}))) return;
      if (document.querySelector(".note-editor")) {
        window.dispatchEvent(new Event("nexus-back"));
        return;
      }
      if (tab !== "ai") {
        setTab("ai");
        return;
      }
      void NativeApp.minimizeApp();
    }).then((handle) => {
      if (gone) void handle.remove();
      else handles.push(handle);
    });
    return () => {
      gone = true;
      for (const handle of handles) void handle.remove();
    };
  }, [tab, drawerOpen, closeDrawer]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    document.documentElement.style.setProperty("--accent", state.accent);
  }, [state.accent]);
  return (
    <NoticeContext.Provider value={setNotice}>
      <main className="app" {...drawer.handlers}>
        <div className="mobile-workspace" inert={drawerOpen}>
          <div className="topbar">
            <button ref={drawerButton} type="button" id="mobile-navigation-trigger" className="brand"
              aria-label="打开导航" aria-expanded={drawerOpen} aria-controls="mobile-drawer"
              aria-description={"同步状态：" + status.message}
              onClick={() => setDrawerOpen(true)}>
              NEXUS
              <span role="img" aria-label={"同步状态：" + status.message} title={status.message}
                data-online={status.peers.some(peer => peer.connected) || undefined} />
            </button>
            <div ref={setHeaderActions} />
          </div>
          {!state.loaded ? (
            <div className="loading">正在打开…</div>
          ) : state.error ? (
            <div className="fatal">
              <h2>本地数据暂时无法读取</h2>
              <p>{state.error}</p>
              <button className="primary" onClick={() => location.reload()}>
                重试
              </button>
            </div>
          ) : (
            <>
              <div className="content" hidden={tab !== "ai"}>
                <Assistant active={tab === "ai" && !settings && !showWelcome && !drawerOpen}
                  headerActions={tab === "ai" ? headerActions : null} navigate={setTab} onIncoming={showIncomingComposer} />
              </div>
              {tab !== "ai" && (
                <div className="content" key={tab}>
                  {tab === "notes" ? <Notes /> : tab === "knowledge" ? <Memories /> : <Schedule />}
                </div>
              )}
            </>
          )}
        </div>
        <MobileDrawer open={drawerOpen} tab={tab} surface={drawer.surface} panel={drawer.panel}
          onClose={closeDrawer} onNavigate={page => { setTab(page); closeDrawer(); }}
          onSettings={() => { setDrawerOpen(false); setSettings("top"); }} />
        {settings && (
          <Settings
            onClose={() => setSettings(null)}
            initialSection={settings}
            onOpenWelcome={() => { setSettings(null); setReplayWelcome(true); }}
            engine={engine.current}
            status={status}
            focusDnd={focusDnd}
            invites={invites.current}
            restart={restart}
            pair={async (invite) => {
              if (
                invite.endpoint &&
                (await mobileStore.peerSettings()).transport !== "tailscale"
              ) {
                await mobileStore.savePeer({ transport: "tailscale" });
                await restart();
              }
              if (!engine.current) throw Error("同步尚未就绪");
              await engine.current.pair(invite);
            }}
          />
        )}{" "}
        {showWelcome && <MobileWelcome focusDnd={focusDnd} onClose={closeWelcome} />}
        {notice && (
          <button className="toast" role="alert" onClick={() => setNotice("")}>
            {notice}
          </button>
        )}
      </main>
    </NoticeContext.Provider>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
