import { randomUUID } from "node:crypto";
import { mkdir, writeFile, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { safeStorage } from "electron";
export async function writeJsonAtomic(
  path: string,
  value: unknown,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true }).catch(() => undefined);
  }
}
export function normalizeEndpoint(value: string): string {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    throw new Error("服务地址应使用 HTTPS，本机服务可使用 HTTP。");
  if (url.username || url.password || url.search || url.hash)
    throw new Error("服务地址不能包含账号、密码、查询参数或片段。");
  return url.toString().replace(/\/+$/, "");
}
export function encryptKey(key: string): string {
  if (!safeStorage.isEncryptionAvailable())
    throw new Error("Windows 安全存储不可用，未保存密钥。");
  return safeStorage.encryptString(key).toString("base64");
}
export function decryptKey(key?: string): string | null {
  try {
    return key && safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(Buffer.from(key, "base64"))
      : null;
  } catch {
    return null;
  }
}
