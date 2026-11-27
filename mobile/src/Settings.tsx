import { useEffect, useRef, useState } from "react";
import { ChevronRight, Copy, RefreshCw, Unplug } from "lucide-react";
import {
  decodeInvite,
  encodeInvite,
  randomSecret,
  type PeerSettings,
  type PeerInvite,
} from "../../src/shared/replica";
import type { PeerSync, PeerSyncStatus } from "../../src/shared/peer-sync";
import { mobileStore } from "./store";
import { Sheet, useAction } from "./ui";
import { version } from "../package.json";
import type { FocusDndControls } from "./focus-dnd";
export type SettingsSection = "top" | "model" | "sync";
export function Settings({
  onClose,
  initialSection,
  onOpenWelcome,
  engine,
  status,
  focusDnd,
  invites,
  restart,
  pair,
}: {
  onClose(): void;
  initialSection: SettingsSection;
  onOpenWelcome(): void;
  engine: PeerSync | null;
  status: PeerSyncStatus;
  focusDnd: FocusDndControls;
  invites: Map<string, PeerInvite>;
  restart(): Promise<void>;
  pair(invite: PeerInvite): Promise<void>;
}) {
  const snapshot = mobileStore.snapshot(),
    [base, setBase] = useState(snapshot.ai.baseUrl),
    [model, setModel] = useState(snapshot.ai.model),
    [key, setKey] = useState(""),
    [name, setName] = useState(snapshot.peer.deviceName),
    [host, setHost] = useState(snapshot.peer.signaling.host),
    [transport, setTransport] = useState<PeerSettings["transport"]>(
      snapshot.peer.transport,
    ),
    [turn, setTurn] = useState(snapshot.peer.turn.urls.join("\n")),
    [username, setUsername] = useState(snapshot.peer.turn.username),
    [credential, setCredential] = useState(""),
    [invite, setInvite] = useState(""),
    [incoming, setIncoming] = useState(""),
    [saved, setSaved] = useState("");
  const action = useAction();
  const syncSection = useRef<HTMLElement>(null);
  useEffect(() => {
    if (initialSection !== "sync") return;
    const frame = requestAnimationFrame(() => syncSection.current?.scrollIntoView({block:"start"}));
    return () => cancelAnimationFrame(frame);
  }, [initialSection]);
  return (
    <Sheet title="设置" onClose={onClose}>
      <div className="settings-body">
        <section>
          <h3>模型</h3>
          <form
            className="form"
            onSubmit={(event) => {
              event.preventDefault();
              void action(async () => {
                await mobileStore.saveAi(base, model, key);
                setKey("");
                setSaved("模型设置已保存");
              });
            }}
          >
            <label>
              服务地址
              <input
                type="url"
                value={base}
                onChange={(event) => setBase(event.target.value)}
                required
              />
            </label>
            <label>
              模型名称
              <input
                value={model}
                onChange={(event) => setModel(event.target.value)}
                required
              />
            </label>
            <label>
              API 密钥
              <input
                type="password"
                autoComplete="off"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                placeholder={
                  snapshot.ai.apiKeyConfigured
                    ? "已保存，留空保留"
                    : "填写你的密钥"
                }
              />
            </label>
            <small className="muted">
              图片对话需要支持视觉的模型。密钥由手机单独保存，不随设备同步。
            </small>
            <div className="form-actions">
              {snapshot.ai.apiKeyConfigured && (
                <button
                  type="button"
                  className="text-button danger"
                  onClick={() =>
                    void action(async () => {
                      await mobileStore.saveAi(base, model, "", true);
                      setSaved("密钥已移除");
                    })
                  }
                >
                  移除密钥
                </button>
              )}
              <button className="primary small">保存模型</button>
            </div>
          </form>
        </section>
        <section ref={syncSection} className="settings-sync-section">
          <div className="section-head">
            <h3>设备同步</h3>
            <label className="switch">
              <input
                aria-label="开启设备同步"
                type="checkbox"
                checked={snapshot.peer.enabled}
                onChange={(event) =>
                  void action(async () => {
                    await mobileStore.savePeer({
                      enabled: event.target.checked,
                    });
                    await restart();
                  })
                }
              />
              <span />
            </label>
          </div>
          <p className={"sync-status " + status.state}>
            <i />
            {status.message}
          </p>
          {focusDnd.available && <div className="focus-dnd-setting">
            <div className="section-head">
              <span>跟随电脑专注开启免打扰</span>
              <label className="switch">
                <input type="checkbox" aria-label="跟随电脑专注开启免打扰" checked={focusDnd.state?.enabled ?? false}
                  disabled={!focusDnd.state} onChange={event => {
                    const enabled = event.target.checked;
                    void action(() => focusDnd.setEnabled(enabled));
                  }} />
                <span />
              </label>
            </div>
            {focusDnd.state?.enabled && <p className="muted settings-hint" role="status">{
              !focusDnd.state.authorized ? "需要 Android 免打扰使用权限"
                : focusDnd.state.ruleDisabled ? "系统中的 NEXUS 专注规则已停用"
                : focusDnd.state.active ? "正在跟随电脑专注"
                : status.peers.some(peer => peer.connected) ? "等待电脑开始专注" : "等待设备同步连接"
            }</p>}
            {focusDnd.state?.enabled && !focusDnd.state.authorized && <button type="button" className="secondary" onClick={() => void action(focusDnd.openPermission)}>打开系统授权</button>}
            {focusDnd.error && <p className="muted settings-hint" role="alert">{focusDnd.error}</p>}
          </div>}
          <label className="field">
            连接方式
            <select
              aria-label="同步连接方式"
              value={transport}
              onChange={(event) => {
                const next = event.target.value as PeerSettings["transport"];
                setTransport(next);
                setInvite("");
                void action(async () => {
                  await mobileStore.savePeer({ transport: next });
                  await restart();
                });
              }}
            >
              <option value="tailscale">Tailscale</option>
              <option value="webrtc">WebRTC</option>
            </select>
          </label>
          <label className="field">
            本机名称
            <input
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
              onBlur={() =>
                void action(() => mobileStore.savePeer({ deviceName: name }))
              }
            />
          </label>
          <p className="muted settings-hint">
            {transport === "tailscale"
              ? "先连接 Tailscale，再粘贴电脑生成的配对口令。配对后自动重连。"
              : "电脑与手机同时在线时同步。本地数据始终保留。"}
          </p>
          <div className="pair-buttons">
            <button
              className="secondary"
              disabled={
                !snapshot.peer.enabled ||
                status.state !== "ready" ||
                transport === "tailscale"
              }
              onClick={() =>
                void action(async () => {
                  const settings = await mobileStore.peerSettings(),
                    value: PeerInvite = {
                      deviceId: settings.deviceId,
                      deviceName: settings.deviceName,
                      secret: randomSecret(),
                      expiresAt: Date.now() + 600000,
                    };
                  invites.clear();
                  invites.set(value.secret, value);
                  setInvite(encodeInvite(value));
                })
              }
            >
              生成配对口令
            </button>
            <button
              className="icon"
              aria-label="立即同步"
              disabled={!snapshot.peer.enabled}
              onClick={() =>
                void action(async () => {
                  await mobileStore.expire();
                  await engine?.sync();
                })
              }
            >
              <RefreshCw size={18} />
            </button>
          </div>
          {invite && (
            <div className="source-box">
              <small>
                10 分钟内在电脑粘贴。口令相当于钥匙，只交给自己的设备。
              </small>
              <textarea
                readOnly
                value={invite}
                aria-label="本机配对口令"
                rows={3}
              />
              <button
                className="text-button"
                onClick={() =>
                  void action(async () => {
                    await navigator.clipboard.writeText(invite);
                    setSaved("口令已复制");
                  })
                }
              >
                <Copy size={16} />
                复制口令
              </button>
            </div>
          )}
          <div className="pair-input">
            <textarea
              placeholder="粘贴电脑上的配对口令"
              aria-label="对方配对口令"
              value={incoming}
              onChange={(event) => setIncoming(event.target.value)}
              rows={2}
            />
            <button
              className="secondary"
              disabled={!snapshot.peer.enabled || !incoming.trim()}
              onClick={() =>
                void action(async () => {
                  const value = decodeInvite(incoming);
                  if (value.endpoint) setTransport("tailscale");
                  await pair(value);
                  setIncoming("");
                  setSaved("正在连接对方，请保持两端在线");
                })
              }
            >
              连接设备
            </button>
          </div>
          {snapshot.peer.peers.map((peer) => {
            const live = status.peers.find((value) => value.id === peer.id);
            return (
              <div className="device-row" key={peer.id}>
                <div>
                  <strong>{peer.name}</strong>
                  <small>
                    {live?.connected
                      ? `已连接 · ${live.transport || "加密连接"}`
                      : "离线"}
                    {live?.lastSync
                      ? " · " +
                        new Date(live.lastSync).toLocaleTimeString("zh-CN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : ""}
                  </small>
                </div>
                <button
                  className="icon danger"
                  aria-label={"取消配对 " + peer.name}
                  onClick={() =>
                    void action(async () => {
                      await mobileStore.unpair(peer.id);
                      await restart();
                    })
                  }
                >
                  <Unplug size={18} />
                </button>
              </div>
            );
          })}
          {transport === "webrtc" && (
            <details>
              <summary>跨网络连接</summary>
              <form
                className="form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void action(async () => {
                    const current = await mobileStore.peerSettings();
                    await mobileStore.savePeer({
                      signaling: { ...current.signaling, host: host.trim() },
                      turn: {
                        urls: turn.split(/\s+/).filter(Boolean),
                        username,
                        credential: credential || current.turn.credential,
                      },
                    });
                    await restart();
                    setCredential("");
                    setSaved("连接设置已保存");
                  });
                }}
              >
                <label>
                  协调服务
                  <input
                    value={host}
                    onChange={(event) => setHost(event.target.value)}
                  />
                </label>
                <label>
                  TURN 地址
                  <textarea
                    rows={2}
                    placeholder="turns:example.com:5349"
                    value={turn}
                    onChange={(event) => setTurn(event.target.value)}
                  />
                </label>
                <label>
                  TURN 用户名
                  <input
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                  />
                </label>
                <label>
                  TURN 密码
                  <input
                    type="password"
                    autoComplete="off"
                    value={credential}
                    onChange={(event) => setCredential(event.target.value)}
                    placeholder={
                      snapshot.peer.turn.credential
                        ? "已保存，留空保留"
                        : "由中继服务提供"
                    }
                  />
                </label>
                <small className="muted">
                  默认用公开协调服务交换连接信息，正文经过端到端加密。部分移动网络无法直连，需要
                  TURN 中继；未配置时不能保证每个外网都能连通。
                </small>
                <button className="secondary">保存连接设置</button>
              </form>
            </details>
          )}
        </section>
        {snapshot.conflicts.length > 0 && (
          <section>
            <h3>同步冲突</h3>
            {snapshot.conflicts
              .filter(
                (value, index, array) =>
                  array.findIndex((other) => other.key === value.key) === index,
              )
              .map((conflict) => (
                <div className="conflict" key={conflict.key}>
                  <strong>
                    {(conflict.local.data as { title?: string })?.title ||
                      (conflict.remote.data as { title?: string })?.title ||
                      "已删除记录"}
                  </strong>
                  <div className="conflict-options">
                    {(["local", "remote"] as const).map((choice) => (
                      <div key={choice}>
                        <small>
                          {choice === "local" ? "本机版本" : "对方版本"}
                        </small>
                        <p>
                          {conflict[choice].deleted
                            ? "已删除"
                            : JSON.stringify(conflict[choice].data).slice(
                                0,
                                350,
                              )}
                        </p>
                        <button
                          className="secondary small"
                          onClick={() =>
                            void action(() =>
                              mobileStore.resolveConflict(conflict.key, choice),
                            )
                          }
                        >
                          保留{choice === "local" ? "本机" : "对方"}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
          </section>
        )}
        <section>
          <h3>外观</h3>
          <label className="theme-row">
            主题色
            <input
              aria-label="主题色"
              type="color"
              value={snapshot.accent}
              onChange={(event) =>
                void action(() => mobileStore.accent(event.target.value))
              }
            />
          </label>
        </section>
        <section className="settings-welcome-section">
          <button type="button" className="text-button" onClick={onOpenWelcome}>
            使用引导 <ChevronRight size={17} aria-hidden="true" />
          </button>
        </section>
        <p className="saved" role="status">
          {saved}
        </p>
        <p className="version">NEXUS Android {version}</p>
      </div>
    </Sheet>
  );
}
