import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { maxDocumentChars } from "./attachments";

GlobalWorkerOptions.workerSrc = workerUrl;

export async function readPdf(data: Uint8Array): Promise<{content: string; truncated: boolean}> {
  const task = getDocument({data, useWasm:false, disableFontFace:true, useSystemFonts:false});
  const pages: string[] = [];
  let length = 0;
  let number = 0;
  try {
    const document = await task.promise;
    while (number < Math.min(30, document.numPages) && length < maxDocumentChars) {
      const page = await document.getPage(++number);
      const { items } = await page.getTextContent();
      const text = items.map(item => "str" in item ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
      page.cleanup();
      if (text) {
        const block = `第 ${number} 页\n${text}`;
        pages.push(block);
        length += block.length + 2;
      }
    }
    if (!pages.length) throw Error("PDF 没有可提取的文字。扫描件可以转成图片后添加。");
    return {content:pages.join("\n\n"), truncated:number < document.numPages};
  } finally {
    await task.destroy();
  }
}
