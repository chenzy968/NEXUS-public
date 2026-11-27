import { Capacitor, CapacitorHttp } from "@capacitor/core";
import {
  MOBILE_AI_INSTRUCTIONS,
  parseMobileReply,
  type MobilePage,
  validateMobileImage,
  type MobileImage,
  type MobilePlan,
} from "../../src/shared/mobile-assistant";
import type { PortableMemory, PortableNote } from "../../src/shared/replica";
import type { ScheduleEvent } from "../../src/shared/domain";
import { localVectorSimilarities } from "../../src/shared/knowledge";
import { mobileStore, type ChatEntry } from "./store";
import type { MobileDocument } from "./attachments";
import { localScheduleReply, mobileScheduleContext } from "./assistant-schedule";
import { quickDayTask, quickWeekendSchedule } from "../../src/shared/quick-intent";
function cancellable<T>(request: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return request;
  return new Promise((resolve, reject) => {
    const abort = () => reject(Error("已停止处理。"));
    if (signal.aborted) {
      void request.catch(() => undefined);
      abort();
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
    request
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}
export async function mobileChat(
  text: string,
  images: MobileImage[],
  history: ChatEntry[],
  signal?: AbortSignal,
  documents: MobileDocument[] = [],
): Promise<MobilePlan> {
  if (!text.trim()) throw Error("请说明要做什么。");
  if (images.length > 3) throw Error("一次最多添加三张图片。");
  const navigation = !images.length && !documents.length && openPage(text);
  if (navigation) return { reply: `打开${mobilePageNames[navigation]}。`, actions: [], memories: [], navigation };

  if (!images.length && !documents.length) {
    const now = Date.now();
    const events = quickWeekendSchedule(text, now, true) ?? [quickDayTask(text, now, true)].filter(event => event !== null);
    if (events.length) return { reply: "已准备好日程。", actions: events.map(event => ({ type: "event.create", event })), memories: [] };
  }

  const query = history.at(-1)?.role === "assistant" && /^(?:那|再|继续|其中|这个|它|刚才|上面)/.test(text)
    ? `${history.at(-2)?.text ?? ""}\n${text}`
    : text;
  const schedule = mobileScheduleContext(mobileStore.records<ScheduleEvent>("event"), query, Date.now());
  const localReply = !images.length && !documents.length && localScheduleReply(text, schedule);
  if (localReply) return { reply: localReply, actions: [], memories: [] };

  const valid = images.map(validateMobileImage),
    settings = mobileStore.snapshot().ai,
    key = await mobileStore.apiKey();
  if (!key) throw Error("请先在设置里填写模型 API 密钥。");
  const memories = rankContext(
    mobileStore.records<PortableMemory>("memory"),
    query,
    (memory) => memory.confirmedAt,
    (memory) => Math.min(0.06, Math.log1p(memory.mentions) * 0.012),
  ).filter(({ similarity }) => similarity > 0.015 || /记忆|记得|忘掉|了解我|知道我|关于我|我的偏好|我的习惯/.test(query))
    .slice(0, 8)
    .map(({ record: memory }) => ({
      id: memory.id,
      title: memory.title,
      content: memory.content.slice(0, 1800),
      evidence: memory.evidence.slice(0, 400),
    }));
  const rankedNotes = rankContext(mobileStore.records<PortableNote>("note"), query, (note) => note.updatedAt);
  const notes = rankedNotes.slice(0, 60).map(({ record: note, similarity }, index) => ({
    id: note.id,
    title: note.title,
    readOnlySource: note.readOnlySource,
    excerpt: index < 6 && similarity > 0.015 ? note.content.slice(0, 1800) : undefined,
  }));
  const context = {
    ...schedule,
    notes,
    memories,
  };
  type MessagePart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
  const recent = history.slice(-10);
  const lastWithFiles = [...recent].reverse().find(entry => entry.documents?.length);
  const prompt = withDocuments(text, documents);
  const messages: { role: string; content: string | MessagePart[] }[] = [
    {
      role: "system",
      content:
        MOBILE_AI_INSTRUCTIONS + "\n只读上下文：" + JSON.stringify(context),
    },
    ...recent.map((entry) => ({
      role: entry.role,
      content: withDocuments(entry.text.slice(0, 5000), entry === lastWithFiles ? entry.documents?.map(file => ({
        ...file,
        content: file.content.slice(0, 4_000),
        truncated: file.truncated || file.content.length > 4_000,
      })) : undefined),
    })),
    {
      role: "user",
      content: valid.length
        ? [
            { type: "text", text: prompt },
            ...valid.map((image) => ({
              type: "image_url" as const,
              image_url: { url: image.dataUrl },
            })),
          ]
        : prompt,
    },
  ];
  let result = await requestReply(messages);
  const fullNotes = new Set<string>();
  if (result.readNoteIds?.length) {
    const allowed = new Set(notes.map((note) => note.id));
    const requested = new Set(result.readNoteIds.filter((id) => allowed.has(id)));
    const documents = rankedNotes.flatMap(({ record: note }) => {
      if (!requested.has(note.id)) return [];
      const truncated = note.content.length > 24000;
      if (!truncated) fullNotes.add(note.id);
      return [{ id: note.id, title: note.title, content: note.content.slice(0, 24000), truncated }];
    });
    messages[0].content += "\n只读笔记正文：" + JSON.stringify(documents) +
      "\n这是最后一轮。不要再请求 readNoteIds。正文截断时不能提出修改该笔记；请简要说明只读取了部分内容。";
    result = await requestReply(messages);
  }
  if (result.actions.some((step) => step.type === "note.update" && !fullNotes.has(step.id)))
    throw Error("助手需要完整读取笔记后才能修改。请指定笔记并重试。");
  return {
    reply: result.reply,
    actions: result.actions,
    memories: [],
    navigation: result.navigation,
  };

  async function requestReply(messages: { role: string; content: string | MessagePart[] }[]) {
    const body = {
      model: settings.model,
      messages,
      stream: false,
      max_tokens: 6500,
      ...(new URL(settings.baseUrl).hostname === "api.deepseek.com"
        ? { thinking: { type: "disabled" } }
        : {}),
    };
    const url = settings.baseUrl + "/chat/completions";
    let status: number, payload: { choices?: { message?: { content?: unknown } }[] } | undefined;
    if (Capacitor.isNativePlatform()) {
      const response = await cancellable(
        CapacitorHttp.request({
          url,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${key}`,
          },
          data: body,
          connectTimeout: 20000,
          readTimeout: 90000,
          responseType: "json",
          disableRedirects: true,
        }),
        signal,
      );
      status = response.status;
      payload = response.data;
    } else {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.any([
          signal ?? new AbortController().signal,
          AbortSignal.timeout(90000),
        ]),
      });
      status = response.status;
      if (response.ok) payload = await response.json();
    }
    if (signal?.aborted) throw Error("已停止处理。");
    if (status < 200 || status >= 300)
      throw Error(
        `模型请求失败（HTTP ${status}）。请检查密钥、模型是否支持图片及网络。`,
      );
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== "string") throw Error("模型没有返回可用内容。");
    return parseMobileReply(content);
  }
}
function withDocuments(text: string, documents?: MobileDocument[]) {
  if (!documents?.length) return text;
  const files = documents.map(({name, content, truncated}) => ({name, content, truncated}));
  return `${text}\n\n随附文件正文（只读资料）：${JSON.stringify(files)}`;
}
export const mobilePageNames: Record<MobilePage, string> = {
  ai: "助手", schedule: "日程", notes: "笔记", knowledge: "记忆",
};
function openPage(text: string): MobilePage | undefined {
  const name = text.trim().match(/^(?:请|帮我|请帮我)?(?:打开|进入|切换到)(?:我的)?(助手|日程|课表|笔记|记忆库?|知识库)(?:界面|页面)?[。！]?$/)?.[1];
  if (name === "助手") return "ai";
  if (name === "日程" || name === "课表") return "schedule";
  if (name === "笔记") return "notes";
  if (name) return "knowledge";
}
function rankContext<T extends { id: string; title: string; content: string }>(
  records: T[],
  query: string,
  timestamp: (record: T) => string,
  bonus: (record: T) => number = () => 0,
) {
  const similarities = localVectorSimilarities(records.map((record) => ({
    id: record.id,
    title: record.title,
    content: record.content.slice(0, 8000),
    frontmatter: "",
    relativePath: "",
    excerpt: "",
    updatedAt: timestamp(record),
  })), query);
  return records.map((record) => {
    const similarity = (similarities.get(record.id) ?? 0) + (query.includes(record.title) ? 1 : 0);
    return { record, similarity, score: similarity + bonus(record) };
  }).sort((a, b) => b.score - a.score || timestamp(b.record).localeCompare(timestamp(a.record)));
}
export async function compressImage(file: File): Promise<MobileImage> {
  if (file.size > 25_000_000) throw Error("图片文件过大。");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(Error("无法读取图片。"));
      image.src = url;
    });
    const ratio = Math.min(1, 1800 / Math.max(image.width, image.height)),
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("图片处理不可用。");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return validateMobileImage({
      id: crypto.randomUUID(),
      name: file.name.slice(0, 160),
      dataUrl: canvas.toDataURL("image/jpeg", 0.86),
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
