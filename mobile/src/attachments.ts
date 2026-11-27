import type { MobileImage } from "../../src/shared/mobile-assistant";
import { compressImage } from "./ai";

export const maxAttachments = 3;
export const maxDocumentChars = 18_000;
export const attachmentAccept = "image/*,.pdf,.docx,.txt,.md,.markdown,.csv,.json";
const maxAttachmentBytes = 25_000_000;

export interface MobileDocument {
  id: string;
  name: string;
  content: string;
  truncated: boolean;
}

export type MobileAttachment = ({ kind: "image" } & MobileImage) | ({ kind: "document" } & MobileDocument);

export async function prepareAttachment(file: File): Promise<MobileAttachment> {
  if (file.size > maxAttachmentBytes) throw Error("文件超过 25 MB。");
  const type = file.type.toLowerCase().split(";")[0];
  const ext = file.name.toLowerCase().split(".").at(-1) ?? "";
  if (type.startsWith("image/") || /^(jpe?g|png|webp|bmp|gif|avif|heif|heic)$/.test(ext)) {
    if (type === "image/svg+xml") throw Error("请将 SVG 导出为普通图片后添加。");
    return {kind:"image", ...await compressImage(file)};
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let content: string;
  let truncated = false;
  if (type === "application/pdf" || ext === "pdf") {
    const { readPdf } = await import("./pdf-attachment");
    ({content, truncated} = await readPdf(bytes));
  } else if (type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || ext === "docx") {
    content = await readWord(bytes);
  } else if (/^(text\/(plain|x-markdown|markdown|csv)|application\/json)$/.test(type) || /^(txt|md|markdown|csv|json)$/.test(ext)) {
    content = readText(bytes);
  } else {
    throw Error("支持图片、PDF、DOCX、TXT、Markdown、CSV 和 JSON。");
  }
  const cleaned = content.trim();
  if (!cleaned) throw Error("文件中没有可读取的文字。");
  return {
    kind:"document",
    id:crypto.randomUUID(),
    name:file.name.slice(0, 160) || "附件",
    content:cleaned.slice(0, maxDocumentChars),
    truncated:truncated || cleaned.length > maxDocumentChars,
  };
}

function readText(bytes: Uint8Array): string {
  const utf16 = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le"
    : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : undefined;
  let text;
  try { text = new TextDecoder(utf16 ?? "utf-8", {fatal:true}).decode(bytes); }
  catch { text = new TextDecoder("gb18030", {fatal:true}).decode(bytes); }
  if (text.includes("\0")) throw Error("无法识别文本文件的编码。");
  return text;
}

async function readWord(bytes: Uint8Array): Promise<string> {
  const { unzipSync } = await import("fflate");
  const path = "word/document.xml";
  let oversized = false;
  const entry = unzipSync(bytes, {filter:file => {
    if (file.name !== path) return false;
    oversized = file.originalSize > 3_000_000;
    return !oversized;
  }})[path];
  if (oversized) throw Error("Word 正文过大。");
  if (!entry) throw Error("找不到 Word 正文。");
  const xml = readText(entry);
  if (/<!DOCTYPE/i.test(xml)) throw Error("无法读取 Word 正文。");
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) throw Error("文件中的 Word 正文已损坏。");
  const namespace = document.documentElement.namespaceURI;
  return Array.from(document.getElementsByTagNameNS(namespace, "p"), paragraph =>
    Array.from(paragraph.getElementsByTagNameNS(namespace, "t"), node => node.textContent ?? "").join("")
  ).join("\n");
}
