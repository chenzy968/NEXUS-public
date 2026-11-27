import { useEffect, useRef, useState } from "react";
import { Copy, RefreshCw, Smartphone, Unplug, X } from "lucide-react";
import type { DesktopSyncSnapshot } from "../../shared/peer-desktop";
import type { PeerSettings } from "../../shared/replica";
import "./mobile-sync.css";
export function MobileSyncPanel({ onClose }: { onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null),
    [snapshot, setSnapshot] = useState<DesktopSyncSnapshot | null>(null),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(""),
    [name, setName] = useState(""),
    [enabled, setEnabled] = useState(false),
    [host, setHost] = useState("0.peerjs.com"),
    [transport, setTransport] = useState<PeerSettings["transport"]>("webrtc"),
    [port, setPort] = useState(42831),
    [turn, setTurn] = useState(""),
    [username, setUsername] = useState(""),
    [credential, setCredential] = useState(""),
    [clearCredential, setClearCredential] = useState(false),
    [invite, setInvite] = useState(""),
    [incoming, setIncoming] = useState("");
  const load = async (initial = false) => {
    const value = await window.nexus!.sync.snapshot();
    setSnapshot(value);
    if (initial) {
      setName(value.settings.deviceName);
      setEnabled(value.settings.enabled);
      setHost(value.settings.signaling.host);
      setTransport(value.settings.transport);
      setPort(value.settings.tailnet.port);
      setTurn(value.settings.turn.urls.join("\n"));
      setUsername(value.settings.turn.username);
    }
  };
  const run = async (work: () => Promise<unknown>) => {
    setError("");
    try {
      await work();
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : "同步操作失败。");
    }
  };
  useEffect(() => {
    ref.current?.showModal();
    void run(() => load(true));
    const stop = window.nexus!.sync.onState(
      () => void load().catch(() => undefined),
    );
    return () => {
      stop();
      ref.current?.close();
    };
  }, []);
  const save = async (nextEnabled = enabled, nextTransport = transport) => {
    if (!snapshot) return;
    await window.nexus!.sync.saveSettings({
      enabled: nextEnabled,
      deviceName: name,
      transport: nextTransport,
      tailnet: { host: snapshot.settings.tailnet.host, port },
      signaling: { ...snapshot.settings.signaling, host: host.trim() },
      turn: {
        urls: turn.split(/\s+/).filter(Boolean),
        username,
        credential: credential || undefined,
        clearCredential,
      },
    });
    setCredential("");
    setClearCredential(false);
    setSaved("设置已保存");
  };
  return (
    <dialog
      className="mobile-sync-panel"
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header>
        <div>
          <Smartphone size={21} />
          <h2>手机同步</h2>
        </div>
        <button
          className="icon-button"
          aria-label="关闭手机同步"
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </header>
      <div className="mobile-sync-body">
        {!snapshot ? (
          <p>正在读取…</p>
        ) : (
          <>
            <section>
              <div className="mobile-sync-heading">
                <h3>连接设备</h3>
                <label className="mobile-sync-check">
                  <input
                    type="checkbox"
                    checked={enabled}
                    aria-label="开启手机同步"
                    onChange={(event) => {
                      setEnabled(event.target.checked);
                      void run(() => save(event.target.checked));
                    }}
                  />
                  开启同步
                </label>
              </div>
              <p className={"mobile-sync-status " + snapshot.status.state}>
                {snapshot.status.message}
              </p>
              <label className="mobile-sync-field">
                连接方式
                <select
                  aria-label="同步连接方式"
                  value={transport}
                  onChange={(event) => {
                    const next = event.target
                      .value as PeerSettings["transport"];
                    setTransport(next);
                    setInvite("");
                    void run(() => save(enabled, next));
                  }}
                >
                  <option value="tailscale">Tailscale</option>
                  <option value="webrtc">WebRTC</option>
                </select>
              </label>
              {transport === "tailscale" && (
                <p className="mobile-sync-help">
                  两端先连接 Tailscale，再把电脑生成的配对口令粘贴到手机。
                  {snapshot.settings.tailnet.host
                    ? `本机地址：${snapshot.settings.tailnet.host}:${snapshot.settings.tailnet.port}`
                    : ""}
                </p>
              )}
              <label className="mobile-sync-field">
                本机名称
                <input
                  value={name}
                  maxLength={80}
                  onChange={(event) => setName(event.target.value)}
                  onBlur={() => void run(() => save())}
                />
              </label>
              <p className="mobile-sync-help">
                电脑和手机同时在线时同步日程、课表、笔记与 AI
                记忆。手机离线也能使用已同步的数据。
              </p>
              <div className="mobile-sync-pair">
                <button
                  className="plugin-primary-button"
                  disabled={!enabled || snapshot.status.state !== "ready"}
                  onClick={() =>
                    void run(async () =>
                      setInvite(await window.nexus!.sync.createInvite()),
                    )
                  }
                >
                  生成配对口令
                </button>
                <button
                  className="plugin-secondary-button"
                  disabled={!enabled}
                  onClick={() =>
                    void run(() => window.nexus!.sync.requestSync())
                  }
                >
                  <RefreshCw size={15} />
                  立即同步
                </button>
              </div>
              {invite && (
                <div className="mobile-sync-code">
                  <small>
                    10 分钟内在手机设置中粘贴。口令只交给自己的设备。
                  </small>
                  <textarea
                    readOnly
                    value={invite}
                    aria-label="电脑配对口令"
                    rows={3}
                  />
                  <button
                    className="plugin-secondary-button"
                    onClick={() =>
                      void run(async () => {
                        await navigator.clipboard.writeText(invite);
                        setSaved("口令已复制");
                      })
                    }
                  >
                    <Copy size={14} />
                    复制
                  </button>
                </div>
              )}
              {transport === "webrtc" && (
                <div className="mobile-sync-code">
                  <textarea
                    rows={2}
                    value={incoming}
                    aria-label="手机配对口令"
                    placeholder="也可以在这里粘贴手机的配对口令"
                    onChange={(event) => setIncoming(event.target.value)}
                  />
                  <button
                    className="plugin-secondary-button"
                    disabled={!enabled || !incoming.trim()}
                    onClick={() =>
                      void run(async () => {
                        await window.nexus!.sync.pair(incoming);
                        setIncoming("");
                        setSaved("正在连接，请保持两端在线");
                      })
                    }
                  >
                    连接手机
                  </button>
                </div>
              )}
              {snapshot.settings.peers.map((peer) => {
                const live = snapshot.status.peers.find(
                  (value) => value.id === peer.id,
                );
                return (
                  <div className="mobile-sync-device" key={peer.id}>
                    <div>
                      <strong>{peer.name}</strong>
                      <small>
                        {live?.connected
                          ? "已连接 · " + (live.transport || "加密连接")
                          : "离线"}
                        {live?.lastSync
                          ? " · " +
                            new Date(live.lastSync).toLocaleTimeString(
                              "zh-CN",
                              { hour: "2-digit", minute: "2-digit" },
                            )
                          : ""}
                      </small>
                    </div>
                    <button
                      className="icon-button"
                      aria-label={"取消配对 " + peer.name}
                      onClick={() =>
                        void run(() => window.nexus!.sync.unpair(peer.id))
                      }
                    >
                      <Unplug size={17} />
                    </button>
                  </div>
                );
              })}
            </section>
            <section>
              <h3>同步范围</h3>
              <div className="mobile-sync-counts">
                <span>
                  日程与课程<strong>{snapshot.counts.event}</strong>
                </span>
                <span>
                  笔记<strong>{snapshot.counts.note}</strong>
                </span>
                <span>
                  AI 记忆<strong>{snapshot.counts.memory}</strong>
                </span>
              </div>
              <p className="mobile-sync-help">
                Obsidian 原文只读；手机编辑时另存为 NEXUS 笔记。普通笔记和 AI
                记忆分开，API 密钥不参与同步。来源图片保留在拍摄它的设备。
              </p>
            </section>
            <section>
              <details>
                <summary>外网连接设置</summary>
                {transport === "tailscale" ? (
                  <>
                    <label className="mobile-sync-field">
                      同步端口
                      <input
                        aria-label="Tailscale 同步端口"
                        type="number"
                        min={1024}
                        max={65535}
                        value={port}
                        onChange={(event) =>
                          setPort(Number(event.target.value))
                        }
                      />
                    </label>
                    <button
                      className="plugin-secondary-button"
                      onClick={() => void run(() => save())}
                    >
                      保存连接设置
                    </button>
                  </>
                ) : (
                  <>
                    <p className="mobile-sync-help">
                      默认使用公开协调服务帮助设备找到彼此，正文端到端加密。部分移动网络需要
                      TURN 中继才能互通；不配置中继时无法保证所有网络都能直连。
                    </p>
                    <label className="mobile-sync-field">
                      协调服务
                      <input
                        value={host}
                        onChange={(event) => setHost(event.target.value)}
                      />
                    </label>
                    <label className="mobile-sync-field">
                      TURN 地址
                      <textarea
                        rows={2}
                        value={turn}
                        placeholder="turns:example.com:5349"
                        onChange={(event) => setTurn(event.target.value)}
                      />
                    </label>
                    <div className="mobile-sync-columns">
                      <label className="mobile-sync-field">
                        用户名
                        <input
                          value={username}
                          onChange={(event) => setUsername(event.target.value)}
                        />
                      </label>
                      <label className="mobile-sync-field">
                        密码
                        <input
                          type="password"
                          autoComplete="off"
                          value={credential}
                          placeholder={
                            snapshot.settings.turn.credentialConfigured
                              ? "已保存，留空保留"
                              : "中继服务密码"
                          }
                          onChange={(event) =>
                            setCredential(event.target.value)
                          }
                        />
                      </label>
                    </div>
                    <label className="mobile-sync-check">
                      <input
                        type="checkbox"
                        checked={clearCredential}
                        onChange={(event) =>
                          setClearCredential(event.target.checked)
                        }
                      />
                      清除已保存的中继密码
                    </label>
                    <button
                      className="plugin-secondary-button"
                      onClick={() => void run(() => save())}
                    >
                      保存连接设置
                    </button>
                  </>
                )}
              </details>
            </section>
            {snapshot.conflicts.length > 0 && (
              <section>
                <h3>需要处理的冲突</h3>
                {snapshot.conflicts
                  .filter(
                    (value, index, array) =>
                      array.findIndex((other) => other.key === value.key) ===
                      index,
                  )
                  .map((conflict) => (
                    <div className="mobile-sync-conflict" key={conflict.key}>
                      <strong>
                        {(conflict.local.data as { title?: string })?.title ||
                          (conflict.remote.data as { title?: string })?.title ||
                          "已删除记录"}
                      </strong>
                      <div className="mobile-sync-columns">
                        {(["local", "remote"] as const).map((choice) => (
                          <div key={choice}>
                            <small>
                              {choice === "local" ? "这台电脑" : "另一台设备"}
                            </small>
                            <pre>
                              {conflict[choice].deleted
                                ? "已删除"
                                : JSON.stringify(
                                    conflict[choice].data,
                                    null,
                                    2,
                                  ).slice(0, 1000)}
                            </pre>
                            <button
                              className="plugin-secondary-button"
                              onClick={() =>
                                void run(() =>
                                  window.nexus!.sync.resolve({
                                    key: conflict.key,
                                    choice,
                                  }),
                                )
                              }
                            >
                              保留此版本
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
              </section>
            )}
          </>
        )}
        {(error || snapshot?.error) && (
          <p className="mobile-sync-error" role="alert">
            {error || snapshot?.error}
          </p>
        )}
        <p className="mobile-sync-saved" role="status">
          {saved}
        </p>
      </div>
      <footer>
        <button className="plugin-primary-button" onClick={onClose}>
          完成
        </button>
      </footer>
    </dialog>
  );
}
