import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUp,
  ImagePlus,
  Camera as CameraIcon,
  ArrowUpRight,
  History,
  RotateCcw,
  X,
  Trash2,
  FileText,
  Paperclip,
  Plus,
  Mic,
} from "lucide-react";
import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";
import type {
  MobilePage,
  MobilePlan,
} from "../../src/shared/mobile-assistant";
import {
  canonical,
  recordKey,
  type PortableMemory,
} from "../../src/shared/replica";
import { mobileStore, type ChatConversation, type ChatEntry } from "./store";
import { mobileChat, mobilePageNames } from "./ai";
import { canDirectlyAddSchedule } from "../../src/shared/quick-intent";
import { attachmentAccept, maxAttachments, prepareAttachment, type MobileAttachment, type MobileDocument } from "./attachments";
import { openSharedFile, useIncomingShare, type IncomingShare } from "./incoming";
import { useDictation, useHoldForDictation } from "./dictation";
import { AssistantMascot, type MoveMascot } from "../../src/renderer/plugins/ai/AssistantMascot";
import type { AssistantActivity } from "../../src/renderer/plugins/ai/AssistantRing";
import { useGreeting, ReplyText } from "./assistant-motion";
import { haptic } from "./haptics";
import "./assistant-mobile.css";
import { storage } from "./storage";
import { Empty, NoticeContext, Sheet, localInput, useAction } from "./ui";
function describe(action: MobilePlan["actions"][number]) {
  if (action.type === "event.create") return `添加日程 · ${action.event.title}`;
  if (action.type === "event.update") return "修改日程";
  if (action.type === "event.delete") return "删除日程";
  if (action.type === "note.create" || action.type === "note.update")
    return `${action.type === "note.create" ? "新建" : "修改"}笔记 · ${action.title}`;
  if (action.type === "note.delete") return "删除笔记";
  if (action.type === "memory.update") return `修正记忆 · ${action.title}`;
  return "删除记忆";
}
function Picture({ id }: { id: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let alive = true;
    void storage
      .image(id)
      .then((value) => {
        if (alive && value) setUrl(value);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id]);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" aria-label="查看来源图片">
      <img className="chat-picture" src={url} alt="来源图片" />
    </a>
  ) : (
    <small className="muted">图片保存在来源设备</small>
  );
}

function DocumentName({ file }: { file: MobileDocument }) {
  return (
    <span className="composer-document" title={file.name}>
      <FileText aria-hidden="true" size={19} />
      <span>
        <strong>{file.name}</strong>
        {file.truncated && <small>部分正文</small>}
      </span>
    </span>
  );
}

function ConversationHistory({ conversations, onOpen, onClose }: {
  conversations: ChatConversation[];
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLocaleLowerCase();
  const visible = conversations.filter((conversation) => !term ||
    conversation.title.toLocaleLowerCase().includes(term) ||
    conversation.entries.some((entry) => entry.text.toLocaleLowerCase().includes(term)),
  ).sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  return (
    <Sheet title="聊天记录" onClose={onClose}>
      <div className="mobile-chat-history">
        {!!conversations.length && <input type="search" aria-label="搜索聊天" placeholder="搜索聊天" value={search}
          onChange={(event) => setSearch(event.target.value)} />}
        {visible.map((conversation) => (
          <button className="mobile-chat-history-row" key={conversation.id} type="button" onClick={() => onOpen(conversation.id)}>
            <strong>{conversation.title}</strong>
            <small>{conversation.updatedAt
              ? new Date(conversation.updatedAt).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric", year: "numeric" })
              : "旧版对话"}</small>
          </button>
        ))}
        {!visible.length && <p className="muted">{term ? "没有匹配的对话" : "暂无往期对话"}</p>}
      </div>
    </Sheet>
  );
}

export function Assistant({ active, headerActions, navigate, onIncoming }: {
  active: boolean;
  headerActions: HTMLElement | null;
  navigate: (page: MobilePage) => void;
  onIncoming(): void;
}) {
  const [text, setText] = useState(""),
    [attachments, setAttachments] = useState<MobileAttachment[]>([]),
    [importing, setImporting] = useState(0),
    [attachmentOpen, setAttachmentOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [activity, setActivity] = useState<AssistantActivity>("idle"),
    [liveReply, setLiveReply] = useState(""),
    [selection, setSelection] = useState<{ text: string; bounds: DOMRect } | null>(null),
    [quote, setQuote] = useState(""),
    [question, setQuestion] = useState(""),
    [conversationId, setConversationId] = useState<string | null>(null),
    [historyOpen, setHistoryOpen] = useState(false),
    [resetOpen, setResetOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    attachmentControl = useRef<HTMLDivElement>(null),
    attachmentTrigger = useRef<HTMLButtonElement>(null),
    composerInput = useRef<HTMLTextAreaElement>(null),
    list = useRef<HTMLDivElement>(null),
    reply = useRef<HTMLSpanElement>(null),
    move = useRef<MoveMascot | null>(null),
    timer = useRef(0),
    flightTimers = useRef<number[]>([]),
    controller = useRef<AbortController | null>(null),
    pickingImage = useRef(false),
    canReturnToGreeting = useRef(false),
    draftAttachments = useRef<MobileAttachment[]>([]),
    draftVersion = useRef(0),
    action = useAction();
  const attachmentMenu = useId();
  const notice = useContext(NoticeContext);
  const dictation = useDictation(active, result => {
    const existing = composerInput.current?.value ?? text;
    const merged = existing.trim() ? `${existing.trimEnd()}\n${result}` : result;
    setText(merged.slice(0, 8000));
    if (merged.length > 8000) notice("输入框最多容纳 8000 字，已保留可放入的部分。");
  }, notice);
  const dictating = dictation.phase !== "idle";
  const holdToSpeak = useHoldForDictation(dictation.available && active && !busy && !dictating && !importing, () => {
    setAttachmentOpen(false);
    dictation.start();
  });
  const { conversations } = mobileStore.snapshot();
  const conversation = conversations.find((value) => value.id === conversationId);
  const chat = useMemo(() => conversation ? mobileStore.chatHistory(conversation) : [], [conversation]);
  const greeting = useGreeting(active && !chat.length);

  const replaceAttachments = useCallback((next: MobileAttachment[]) => {
    draftAttachments.current = next;
    setAttachments(next);
  }, []);

  const openConversation = useCallback((id: string | null) => {
    dictation.cancel();
    controller.current?.abort();
    controller.current = null;
    window.clearTimeout(timer.current);
    flightTimers.current.forEach((timeout) => window.clearTimeout(timeout));
    flightTimers.current = [];
    setBusy(false);
    setActivity("idle");
    setLiveReply("");
    setText("");
    draftVersion.current++;
    replaceAttachments([]);
    setQuote("");
    setQuestion("");
    setSelection(null);
    setHistoryOpen(false);
    setResetOpen(false);
    setAttachmentOpen(false);
    setConversationId(id);
  }, [dictation.cancel, replaceAttachments]);
  useLayoutEffect(() => {
    canReturnToGreeting.current = active && !!conversationId && !text.trim() && !attachments.length && !importing && !dictating;
  }, [active, conversationId, text, attachments.length, importing, dictating]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const subscription = NativeApp.addListener("resume", () => {
      if (canReturnToGreeting.current && !controller.current && !pickingImage.current && !document.querySelector("dialog[open]"))
        openConversation(null);
    });
    return () => { void subscription.then((handle) => handle.remove()); };
  }, [openConversation]);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (!active) { setLiveReply(""); setAttachmentOpen(false); }
    return () => {
      window.clearTimeout(timer.current);
      flightTimers.current.forEach((id) => window.clearTimeout(id));
      flightTimers.current = [];
    };
  }, [active]);
  useEffect(() => {
    if (!attachmentOpen && !dictating) return;
    function close(event: Event) {
      event.preventDefault();
      setAttachmentOpen(false);
      if (dictating) dictation.cancel();
    }
    function dismiss(event: PointerEvent) {
      if (!(event.target instanceof Node) || attachmentControl.current?.contains(event.target)) return;
      setAttachmentOpen(false);
    }
    window.addEventListener("nexus-close-transient", close);
    if (attachmentOpen) document.addEventListener("pointerdown", dismiss);
    return () => {
      window.removeEventListener("nexus-close-transient", close);
      document.removeEventListener("pointerdown", dismiss);
    };
  }, [attachmentOpen, dictating, dictation.cancel]);
  useLayoutEffect(() => {
    if (!active || !liveReply || !reply.current) return;
    const bounds = list.current?.getBoundingClientRect();
    const anchor = reply.current.getBoundingClientRect();
    if (bounds && (anchor.bottom > bounds.bottom - 8 || anchor.top < bounds.top))
      list.current?.scrollBy({ top: anchor.top - bounds.top - 15, behavior: "instant" });
    const target = reply.current.getBoundingClientRect();
    move.current?.({ x: target.left + target.width / 2, y: target.top + target.height / 2 });
  }, [active, liveReply]);
  useEffect(() => {
    if (!active || !busy) return;
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "instant" });
  }, [active, busy]);
  useLayoutEffect(() => {
    if (conversationId && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [conversationId]);
  useEffect(() => {
    if (!active) return;
    let timer = 0;
    const updateSelection = () => {
      const selected = window.getSelection();
      const value = selected?.toString().trim();
      const paragraph = (node: Node | null) =>
        (node instanceof Element ? node : node?.parentElement)?.closest(".reply-text");
      window.clearTimeout(timer);
      const anchor = selected && paragraph(selected.anchorNode);
      if (value && selected && selected.rangeCount && anchor &&
          anchor === paragraph(selected.focusNode) && list.current?.contains(anchor)) {
        setSelection({ text: value.slice(0, 2200), bounds: selected.getRangeAt(0).getBoundingClientRect() });
      } else {
        timer = window.setTimeout(() => setSelection(null), 160);
      }
    };
    document.addEventListener("selectionchange", updateSelection);
    return () => {
      document.removeEventListener("selectionchange", updateSelection);
      window.clearTimeout(timer);
      setSelection(null);
    };
  }, [active]);
  useLayoutEffect(() => {
    if (!active || liveReply || busy) return;
    if (selection) {
      const { left, top, width, height } = selection.bounds;
      const pointAt = { x: left + width / 2, y: top + Math.min(height / 2, 35) };
      move.current?.({ x: left - 25, y: pointAt.y, pointAt });
    } else if (activity === "idle") move.current?.(null);
  }, [active, selection, liveReply, busy, activity]);

  function askSelection() {
    if (!selection || busy) return;
    setQuote(selection.text);
    setQuestion("");
    window.getSelection()?.removeAllRanges();
    setSelection(null);
  }
  const finishReply = useCallback(() => {
    window.clearTimeout(timer.current);
    setActivity("complete");
    timer.current = window.setTimeout(() => {
      setLiveReply("");
      setActivity("idle");
    }, 420);
  }, []);
  function workFlight(pages: MobilePage[], open = false) {
    if (!active || !pages.length) return;
    flightTimers.current.forEach((id) => window.clearTimeout(id));
    window.clearTimeout(timer.current);
    setLiveReply("");
    const unique = [...new Set(pages)];
    setActivity("working");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const delay = reduced ? 0 : 415;
    function at(delay: number, run: () => void) {
      flightTimers.current.push(window.setTimeout(run, delay));
    }
    unique.forEach((page, index) => at(index * delay, () => {
      const button = document.querySelector<HTMLElement>(`[data-open] .mobile-drawer [data-tab="${page}"]`)
        ?? document.getElementById("mobile-navigation-trigger");
      if (!button) return;
      const bounds = button.getBoundingClientRect();
      const target = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
      move.current?.({ x: target.x, y: bounds.top - 52, pointAt: target });
      if (!reduced) button.animate(
        [{ transform: "none" }, { transform: "translateY(-3px)" }, { transform: "none" }],
        { duration: 260, delay: 240, easing: "ease-out" },
      );
    }));
    at(delay * unique.length, () => {
      if (open) {
        setActivity("idle");
        navigate(unique[0]);
      } else {
        setActivity("complete");
        at(reduced ? 0 : 340, () => setActivity("idle"));
      }
    });
  }

  async function addFiles(files: (() => Promise<File>)[]) {
    const version = draftVersion.current;
    setImporting(count => count + 1);
    const errors = new Set<string>();
    try {
      for (const load of files) {
        if (draftVersion.current !== version) break;
        if (draftAttachments.current.length >= maxAttachments) {
          errors.add("一条消息最多添加 3 个附件。");
          break;
        }
        try {
          const attachment = await prepareAttachment(await load());
          if (draftVersion.current !== version) break;
          if (draftAttachments.current.length >= maxAttachments) {
            errors.add("一条消息最多添加 3 个附件。");
            break;
          }
          replaceAttachments([...draftAttachments.current, attachment]);
        } catch (error) {
          errors.add(error instanceof Error && /[\u3400-\u9fff]/.test(error.message) ? error.message : "有附件无法读取。");
        }
      }
    } finally {
      setImporting(count => count - 1);
    }
    if (errors.size) throw Error([...errors].join(" "));
  }

  function browse(accept: string) {
    if (!input.current) return;
    input.current.accept = accept;
    input.current.click();
  }

  function acceptIncoming(share: IncomingShare) {
    if (share.text || share.files?.length) {
      onIncoming();
      setHistoryOpen(false);
      setResetOpen(false);
      setAttachmentOpen(false);
      setQuote("");
    }
    return action(async () => {
      const selected = share.text?.trim();
      if (selected) {
        const existing = composerInput.current?.value ?? text;
        const merged = existing.trim() ? `${existing}\n\n${selected}` : selected;
        setText(merged.slice(0, 8000));
        requestAnimationFrame(() => composerInput.current?.focus());
        if (merged.length > 8000) throw Error("输入框最多容纳 8000 字，已保留可放入的部分。");
      }
      if (share.files?.length) await addFiles(share.files.map(file => () => openSharedFile(file)));
      if (share.notice) throw Error(share.notice);
    });
  }
  useIncomingShare(acceptIncoming, message => { void action(async () => { throw Error(message); }); });
  const pick = (source: CameraSource) =>
    void action(async () => {
      if (Capacitor.isNativePlatform()) {
        pickingImage.current = true;
        try {
          const photo = await Camera.getPhoto({
            quality: 90,
            resultType: CameraResultType.DataUrl,
            source,
            allowEditing: false,
            correctOrientation: true,
          });
          if (photo.dataUrl) {
            const blob = await (await fetch(photo.dataUrl)).blob();
            await addFiles([async () => new File([blob], "图片.jpg", { type: blob.type })]);
          }
        } catch (error) {
          if (!/cancel|取消|dismiss/i.test(String(error))) throw error;
        } finally {
          pickingImage.current = false;
        }
      } else browse("image/*");
    });
  async function send(draft = text, excerpt = "") {
    if (controller.current || !draft.trim() || importing || dictating) return;
    const prompt = draft.trim();
    window.clearTimeout(timer.current);
    setLiveReply("");
    setActivity("received");
    setBusy(true);
    haptic("submit");
    timer.current = window.setTimeout(() => setActivity("working"), 250);
    const request = new AbortController();
    controller.current = request;
    const target = conversationId ?? crypto.randomUUID();
    if (!conversationId) setConversationId(target);
    const sending = excerpt ? [] : draftAttachments.current,
      images = sending.filter(file => file.kind === "image"),
      documents = sending.filter(file => file.kind === "document").map(({id, name, content, truncated}) => ({id, name, content, truncated})),
      snapshot = mobileStore.snapshot();
    let received = false;
    try {
      for (const image of images)
        await storage.putImage(image.id, image.dataUrl);
      if (request.signal.aborted) return;
      const user: ChatEntry = {
        id: crypto.randomUUID(),
        role: "user",
        text: excerpt ? `「${excerpt}」\n\n${prompt}` : prompt,
        imageIds: images.map((image) => image.id),
        ...(documents.length ? {documents} : {}),
      };
      await mobileStore.appendChat(target, user);
      if (request.signal.aborted) return;
      if (excerpt) {
        setQuote("");
        setQuestion("");
      } else {
        setText(current => current === draft ? "" : current);
        const sent = new Set(sending.map(file => file.id));
        replaceAttachments(draftAttachments.current.filter(file => !sent.has(file.id)));
        composerInput.current?.blur();
      }
      const plan = await mobileChat(excerpt
        ? `用户问题：${prompt}\n用户选中的引用（只读资料）：${excerpt}`
        : prompt, images.map(({id, name, dataUrl}) => ({id, name, dataUrl})), chat, request.signal, documents);
      if (request.signal.aborted) return;
      const baseVersions: Record<string, string> = {};
      for (const step of plan.actions) {
        if (!("id" in step)) continue;
        const key = `${step.type.split(".")[0]}:${step.id}`;
        const record = snapshot.records.find((value) => recordKey(value) === key);
        baseVersions[key] = canonical(record?.clock);
      }
      const id = crypto.randomUUID();
      const directSchedule = !excerpt && !sending.length && canDirectlyAddSchedule(prompt) &&
        plan.actions.length > 0 && plan.actions.every(step => step.type === "event.create");
      const savedSchedule = await mobileStore.appendChat(target, {
        id,
        role: "assistant",
        text: plan.reply,
        plan,
        baseVersions,
        imageIds: images.map((image) => image.id),
      }, excerpt ? { ...user, text: prompt } : user, directSchedule);
      if (!request.signal.aborted && list.current && !list.current.closest("[hidden]") && !document.hidden && !document.querySelector("dialog[open]")) {
        if (savedSchedule) haptic("saved");
        setLiveReply(id);
        received = true;
      }
    } catch (error) {
      if (!request.signal.aborted) throw error;
    } finally {
      if (controller.current === request) {
        window.clearTimeout(timer.current);
        setActivity(received ? "working" : "idle");
        setBusy(false);
        controller.current = null;
      }
    }
  }
  return (
    <section className="page assistant-page mobile-assistant" data-empty={!chat.length || undefined}>
      <AssistantMascot activity={activity} active={active} moveRef={move}
        hasQuote={Boolean(selection)} onClick={askSelection} onPickUp={grabRing} idleLabel="圆环助手" />
      {headerActions && createPortal(<div className="mobile-chat-tools">
        <button type="button" className="icon" aria-haspopup="dialog" aria-label="聊天记录" onClick={() => setHistoryOpen(true)}>
          <History size={19} />
        </button>
        {(!!chat.length || !!text.trim() || !!attachments.length || busy) && (
          <button type="button" className="icon" aria-haspopup="dialog" aria-label="重置当前对话" onClick={() => setResetOpen(true)}>
            <RotateCcw size={18} />
          </button>
        )}
      </div>, headerActions)}
      <div className="messages" ref={list}>
        {!chat.length && <div className="mobile-greeting"><h1 key={greeting}>{greeting}</h1></div>}
        {chat.map((entry) => {
          const live = active && entry.id === liveReply;
          return (
            <article className={"message " + entry.role} key={entry.id} data-live={live || undefined}>
              {entry.role === "assistant" ? (
                <>
                  {live && <span className="reply-anchor" ref={reply} aria-hidden="true" />}
                  <ReplyText message={entry.text} live={live} onDone={finishReply} />
                </>
              ) : <p>{entry.text}</p>}
              {entry.role === "user" &&
                entry.imageIds?.map((id) => <Picture id={id} key={id} />)}
              {entry.role === "user" && entry.documents?.map(file => <DocumentName file={file} key={file.id} />)}
              {conversation && entry.plan && !live && (entry.plan.actions.length > 0 ||
                entry.plan.memories.length > 0) && <Proposal conversationId={conversation.id} entry={entry} onSaved={workFlight} />}
              {entry.plan?.navigation && !live && (
                <button type="button" className="text-button mobile-navigation"
                  onClick={() => workFlight([entry.plan!.navigation!], true)}>
                  打开{mobilePageNames[entry.plan.navigation]} <ArrowUpRight size={13} />
                </button>
              )}
            </article>
          );
        })}
        {busy && (
          <div className="thinking">
            <i /><i /><i />
            <button className="text-button" onClick={() => controller.current?.abort()}>停止</button>
          </div>
        )}
      </div>
      {selection && !busy && (
        <button type="button" className="mobile-quote-button" onMouseDown={(event) => event.preventDefault()}
          onClick={askSelection}>追问选中内容</button>
      )}
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          void action(() => send());
        }}
      >
        {attachments.length > 0 && (
          <div className="attachments">
            {attachments.map((file) => (
              <div key={file.id}>
                {file.kind === "image" ? <img src={file.dataUrl} alt="待发送图片" /> : <DocumentName file={file} />}
                <button
                  type="button"
                  aria-label={file.kind === "image" ? "移除图片" : `移除文件 ${file.name}`}
                  onClick={() => replaceAttachments(draftAttachments.current.filter(value => value.id !== file.id))}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        {importing > 0 && <small className="attachment-loading" role="status">正在读取附件…</small>}
        <textarea
          ref={composerInput}
          aria-label="给助手发消息"
          aria-description={dictation.available ? "长按开始听写" : undefined}
          value={text}
          onChange={(event) => setText(event.target.value)}
          readOnly={dictating}
          rows={1}
          placeholder={dictation.available ? "输入消息，长按听写…" : "输入消息…"}
          maxLength={8000}
          {...holdToSpeak}
        />
        {dictating && <div className="composer-dictation" data-phase={dictation.phase}>
          <span role="status"><Mic size={16} aria-hidden="true" />
            {dictation.phase === "listening" ? "正在听写" : dictation.phase === "processing" ? "正在识别" : "正在准备听写"}
          </span>
          {dictation.phase === "listening" && <button className="text-button" type="button" onClick={dictation.stop}>完成</button>}
          <button className="icon" type="button" onClick={dictation.cancel} aria-label="取消听写"><X size={16} /></button>
        </div>}
        <div className="composer-tools">
          <div className="composer-attach" ref={attachmentControl} onKeyDown={event => {
            if (event.key === "Escape" && attachmentOpen) {
              event.preventDefault();
              setAttachmentOpen(false);
              attachmentTrigger.current?.focus();
            }
          }}>
            <button ref={attachmentTrigger} className="icon composer-attach-button" type="button" aria-label="添加附件"
              aria-expanded={attachmentOpen} aria-controls={attachmentOpen ? attachmentMenu : undefined}
              disabled={busy || importing > 0 || dictating || attachments.length >= maxAttachments}
              onClick={() => setAttachmentOpen(open => !open)}>
              <Plus size={22} aria-hidden="true" />
            </button>
            {attachmentOpen && <div id={attachmentMenu} className="composer-attach-menu" role="group" aria-label="附件">
              <button type="button" onClick={() => {setAttachmentOpen(false); pick(CameraSource.Photos);}}>
                <ImagePlus size={20} aria-hidden="true" />图片
              </button>
              <button type="button" onClick={() => {setAttachmentOpen(false); pick(CameraSource.Camera);}}>
                <CameraIcon size={20} aria-hidden="true" />拍照
              </button>
              <button type="button" onClick={() => {setAttachmentOpen(false); browse(attachmentAccept);}}>
                <Paperclip size={20} aria-hidden="true" />文件
              </button>
            </div>}
          </div>
          <button
            className="send"
            type="submit"
            aria-label="发送"
            disabled={busy || importing > 0 || dictating || !text.trim()}
          >
            <ArrowUp size={22} />
          </button>
        </div>
        <input
          hidden
          ref={input}
          type="file"
          accept={attachmentAccept}
          multiple
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            if (files.length) void action(() => addFiles(files.map(file => async () => file)));
            event.target.value = "";
          }}
        />
      </form>
      {historyOpen && <ConversationHistory conversations={conversations} onOpen={openConversation} onClose={() => setHistoryOpen(false)} />}
      {resetOpen && (
        <Sheet title="重置当前对话？" onClose={() => setResetOpen(false)}>
          <div className="form mobile-chat-reset">
            <p>{chat.length ? "已发送的消息会保存在聊天记录里。" : "重置会清空当前草稿。"}</p>
            <div className="form-actions">
              <button type="button" className="secondary" onClick={() => setResetOpen(false)}>取消</button>
              <button type="button" className="primary" onClick={() => openConversation(null)}>开始新对话</button>
            </div>
          </div>
        </Sheet>
      )}
      {quote && (
        <Sheet title="追问选中内容" onClose={() => setQuote("")}>
          <form className="form" onSubmit={(event) => {
            event.preventDefault();
            void action(() => send(question, quote));
          }}>
            <blockquote className="mobile-quote">{quote}</blockquote>
            <textarea aria-label="追问" placeholder="输入问题…" value={question} rows={2}
              maxLength={5800} onChange={(event) => setQuestion(event.target.value)} />
            <button className="primary" disabled={!question.trim() || busy || dictating}>发送追问</button>
          </form>
        </Sheet>
      )}
    </section>
  );
}

function grabRing() { haptic("grab"); }

export function Memories() {
  const [memory, setMemory] = useState<PortableMemory | null>(null);
  const action = useAction();
  const memories = mobileStore.records<PortableMemory>("memory")
    .sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
  return (
    <section className="page">
      <div className="page-tools"><h1>记忆</h1></div>
      <div className="memory-list">
        {memories.map((value) => (
          <button className="memory-row" key={value.id} onClick={() => setMemory({ ...value })}>
            <strong>{value.title}</strong>
            <p>{value.content}</p>
            <small>提及 {value.mentions} 次</small>
          </button>
        ))}
        {!memories.length && <Empty title="暂无记忆" />}
      </div>
      {memory && (
        <Sheet title="编辑记忆" onClose={() => setMemory(null)}>
          <form
            className="form"
            onSubmit={(event) => {
              event.preventDefault();
              void action(async () => {
                await mobileStore.put("memory", memory.id, {
                  ...memory,
                  confirmedAt: new Date().toISOString(),
                });
                setMemory(null);
              });
            }}
          >
            <label>
              主题
              <input
                value={memory.title}
                required
                maxLength={240}
                onChange={(event) =>
                  setMemory({ ...memory, title: event.target.value })
                }
              />
            </label>
            <label>
              理解
              <textarea
                rows={5}
                value={memory.content}
                required
                maxLength={20000}
                onChange={(event) =>
                  setMemory({ ...memory, content: event.target.value })
                }
              />
            </label>
            <div className="source-box">
              <small>依据 · {memory.sourceLabel}</small>
              <p>{memory.evidence}</p>
              {memory.sourceImageId && <Picture id={memory.sourceImageId} />}
            </div>
            <div className="form-actions">
              <button
                className="icon danger"
                type="button"
                aria-label="删除记忆"
                onClick={() => {
                  if (confirm("删除这条记忆？"))
                    void action(async () => {
                      await mobileStore.put("memory", memory.id, null, true);
                      setMemory(null);
                    });
                }}
              >
                <Trash2 size={20} />
              </button>
              <button className="primary">保存</button>
            </div>
          </form>
        </Sheet>
      )}
    </section>
  );
}
function Proposal({ conversationId, entry, onSaved }: {
  conversationId: string; entry: ChatEntry; onSaved: (pages: MobilePage[]) => void;
}) {
  const [plan, setPlan] = useState(entry.plan!),
    [keep, setKeep] = useState(false),
    [saving, setSaving] = useState(false),
    action = useAction();
  if (entry.applied) return <div className="applied">已保存</div>;
  return (
    <div className="proposal">
      <p className="proposal-title">确认后保存</p>
      {plan.actions.map((step, index) => (
        <div className="proposal-item" key={index}>
          <strong>{describe(step)}</strong>
          {step.type === "event.create" && (
            <>
              <input
                aria-label="日程名称"
                value={step.event.title}
                onChange={(event) =>
                  setPlan({
                    ...plan,
                    actions: plan.actions.map((value, i) =>
                      i === index
                        ? {
                            ...step,
                            event: { ...step.event, title: event.target.value },
                          }
                        : value,
                    ),
                  })
                }
              />
              <div className="form-pair">
                {(["startAt", "endAt"] as const).map((key) => (
                  <label key={key}>
                    {key === "startAt" ? "开始" : "结束"}
                    <input
                      type="datetime-local"
                      value={localInput(step.event[key])}
                      onChange={(event) => {
                        if (event.target.value)
                          setPlan({
                            ...plan,
                            actions: plan.actions.map((value, i) =>
                              i === index
                                ? {
                                    ...step,
                                    event: {
                                      ...step.event,
                                      [key]: new Date(
                                        event.target.value,
                                      ).toISOString(),
                                    },
                                  }
                                : value,
                            ),
                          });
                      }}
                    />
                  </label>
                ))}
              </div>
              <small>
                {step.event.location}
                {step.event.autoDelete ? " · 结束后删除" : ""}
              </small>
            </>
          )}
          {step.type === "event.update" && (
            <p>{[
              step.changes.title,
              step.changes.startAt && localInput(step.changes.startAt).replace("T", " "),
              step.changes.endAt && localInput(step.changes.endAt).replace("T", " "),
              step.changes.location,
              step.changes.notes,
              step.changes.annotation === "exam" ? "考试" : step.changes.annotation === "focus" ? "重点" : step.changes.annotation === "normal" ? "清除重点或考试标记" : "",
              step.changes.annotationNote,
              step.changes.lightCourse === true ? "标为轻松课" : step.changes.lightCourse === false ? "清除轻松课标记" : "",
            ].filter(Boolean).join(" · ")}</p>
          )}
          {step.type === "memory.update" && <p>{step.content}</p>}
          {(step.type === "note.create" || step.type === "note.update") && (
            <p className="preview-text">{step.content}</p>
          )}
          {step.type.endsWith(".delete") && (
            <small className="danger">删除会同步到其他设备</small>
          )}
        </div>
      ))}
      {plan.memories.length > 0 && (
        <div className="proposed-memories">
          <label className="check">
            <input
              type="checkbox"
              checked={keep}
              onChange={(event) => setKeep(event.target.checked)}
            />
            同时记住这些理解
          </label>
          {plan.memories.map((value, index) => (
            <div key={index}>
              <strong>{value.title}</strong>
              <p>{value.content}</p>
              <small>依据：{value.evidence}</small>
            </div>
          ))}
        </div>
      )}
      <button
        className="primary"
        disabled={saving || (!plan.actions.length && !keep)}
        onClick={() =>
          void action(async () => {
            setSaving(true);
            haptic("submit");
            try {
              await mobileStore.apply(
                plan,
                conversationId,
                entry.id,
                keep,
                entry.imageIds ?? [],
              );
              haptic("saved");
              onSaved([
                ...plan.actions.map(({ type }): MobilePage =>
                  type.startsWith("event.") ? "schedule" : type.startsWith("note.") ? "notes" : "knowledge",
                ),
                ...(keep && plan.memories.length ? ["knowledge" as const] : []),
              ]);
            } finally {
              setSaving(false);
            }
          })
        }
      >
        {saving ? "正在保存…" : plan.actions.length ? "确认保存" : "保存记忆"}
      </button>
    </div>
  );
}
