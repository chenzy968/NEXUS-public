import { spawn, type ChildProcess } from "node:child_process";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { app, shell } from "electron";
import { z } from "zod";
import {
  logicMessageSchema,
  logicStateSchema,
  logicTruthSchema,
  type LogicActionResult,
  type LogicMessage,
  type LogicServiceStatus,
  type LogicSnapshot,
  type LogicTruth
} from "../../shared/logic";

const DEFAULT_ROOT = "D:\\编程助手\\logic";
const PORT_START = 8765;
const PORT_COUNT = 10;
const MAX_OUTPUT_CHARS = 20_000;

const settingsSchema = z
  .object({
    rootPath: z.string().trim().min(1)
  })
  .strict();

let managedProcess: ChildProcess | null = null;
let launchPromise: Promise<LogicServiceStatus> | null = null;
let lastError: string | null = null;
let outputTail = "";

function settingsPath(): string {
  return join(app.getPath("userData"), "logic-service.json");
}

function fallbackRoot(): string {
  return process.env.LOGIC_ASSISTANT_ROOT?.trim() || DEFAULT_ROOT;
}

async function getRootPath(): Promise<string> {
  try {
    const parsed = settingsSchema.parse(
      JSON.parse(await readFile(settingsPath(), "utf8"))
    );
    if (isAbsolute(parsed.rootPath)) return parsed.rootPath;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.warn("Unable to read Logic Assistant settings", error);
    }
  }
  return fallbackRoot();
}

async function requestJson<T>(
  port: number,
  path: string,
  init: RequestInit = {},
  timeoutMs = 8_000
): Promise<T> {
  if (!path.startsWith("/") || path.includes("..")) {
    throw new Error("非法的 Logic Assistant API 路径");
  }
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(
      text.replace(/\s+/g, " ").trim().slice(0, 500) ||
        `Logic Assistant 返回 HTTP ${response.status}`
    );
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Logic Assistant 返回了无法解析的数据");
  }
}

async function findPort(): Promise<number | null> {
  const checks = Array.from({ length: PORT_COUNT }, async (_, offset) => {
    const port = PORT_START + offset;
    try {
      const result = await requestJson<{ ok?: unknown }>(
        port,
        "/api/ping",
        {},
        450
      );
      return result.ok === true ? port : null;
    } catch {
      return null;
    }
  });
  const ports = (await Promise.all(checks)).filter(
    (port): port is number => port !== null
  );
  return ports[0] ?? null;
}

function appendOutput(chunk: Buffer): void {
  outputTail = `${outputTail}${chunk.toString("utf8")}`.slice(-MAX_OUTPUT_CHARS);
}

function processIsAlive(): boolean {
  return Boolean(
    managedProcess &&
      managedProcess.exitCode === null &&
      managedProcess.signalCode === null
  );
}

function diagnosticError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const output = outputTail.replace(/\s+/g, " ").trim();
  return output ? `${message} · ${output.slice(-900)}` : message;
}

export async function getLogicStatus(): Promise<LogicServiceStatus> {
  const rootPath = await getRootPath();
  const port = await findPort();
  return {
    connected: port !== null,
    managed: processIsAlive(),
    rootPath,
    port,
    lastError
  };
}

async function waitForExit(timeoutMs: number): Promise<boolean> {
  const startedAt = Date.now();
  while (processIsAlive() && Date.now() - startedAt < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  return !processIsAlive();
}

async function stopOwnedProcess(): Promise<void> {
  if (!managedProcess) return;
  const port = await findPort();
  if (port !== null) {
    try {
      await requestJson(port, "/api/quit", { method: "POST" }, 700);
    } catch {
      // The process may already be exiting; the fallback below is intentional.
    }
  }
  if (!(await waitForExit(1_600)) && managedProcess) {
    managedProcess.kill();
    await waitForExit(700);
  }
  managedProcess = null;
}

export async function startLogicService(): Promise<LogicServiceStatus> {
  if (processIsAlive()) return getLogicStatus();
  if (launchPromise) return launchPromise;

  launchPromise = (async () => {
    const existingPort = await findPort();
    if (existingPort !== null) {
      lastError = null;
      return {
        connected: true,
        managed: false,
        rootPath: await getRootPath(),
        port: existingPort,
        lastError: null
      };
    }

    const rootPath = await getRootPath();
    if (!isAbsolute(rootPath)) {
      throw new Error("编程助手路径必须是绝对路径");
    }
    await access(join(rootPath, "app.py"));
    await access(join(rootPath, "config.ini"));

    outputTail = "";
    lastError = null;
    managedProcess = spawn("py.exe", ["-3.9", "app.py"], {
      cwd: rootPath,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        LOGIC_NO_WINDOW: "1",
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8"
      }
    });
    managedProcess.stdout?.on("data", appendOutput);
    managedProcess.stderr?.on("data", appendOutput);
    managedProcess.once("error", (error) => {
      lastError = diagnosticError(error);
    });
    managedProcess.once("exit", (code, signal) => {
      if (code && code !== 0 && !lastError) {
        lastError = diagnosticError(
          new Error(`Logic Assistant 已退出（${code}${signal ? `, ${signal}` : ""}）`)
        );
      }
      managedProcess = null;
    });

    const startedAt = Date.now();
    while (Date.now() - startedAt < 14_000) {
      const port = await findPort();
      if (port !== null) {
        return {
          connected: true,
          managed: true,
          rootPath,
          port,
          lastError: null
        };
      }
      if (!processIsAlive()) break;
      await new Promise((resolve) => setTimeout(resolve, 220));
    }

    if (managedProcess) {
      managedProcess.kill();
      managedProcess = null;
    }
    lastError =
      outputTail.replace(/\s+/g, " ").trim().slice(-1_200) ||
      "后台没有在 14 秒内开放本地端口。";
    throw new Error(lastError);
  })()
    .catch((error) => {
      lastError = diagnosticError(error);
      throw new Error(lastError);
    })
    .finally(() => {
      launchPromise = null;
    });

  return launchPromise;
}

export async function getLogicSnapshot(since = 0): Promise<LogicSnapshot> {
  const boundedSince = Number.isFinite(since)
    ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(since)))
    : 0;
  const status = await getLogicStatus();
  if (!status.connected || status.port === null) {
    return { service: status, state: null, messages: [], lastId: boundedSince };
  }

  try {
    const [rawState, rawMessages] = await Promise.all([
      requestJson<unknown>(status.port, "/api/state", {}, 4_000),
      requestJson<unknown>(
        status.port,
        `/api/messages?since=${boundedSince}`,
        {},
        4_000
      )
    ]);
    const state = logicStateSchema.parse(rawState);
    const envelope = rawMessages as {
      messages?: unknown;
      last_id?: unknown;
    };
    const parsedMessages: LogicMessage[] = Array.isArray(envelope.messages)
      ? envelope.messages
          .map((message) => logicMessageSchema.safeParse(message))
          .filter((result) => result.success)
          .map((result) => result.data)
      : [];
    const lastId =
      typeof envelope.last_id === "number" && Number.isFinite(envelope.last_id)
        ? Math.max(0, Math.floor(envelope.last_id))
        : parsedMessages.reduce(
            (largest, message) => Math.max(largest, message.id),
            boundedSince
          );
    lastError = null;
    return { service: status, state, messages: parsedMessages, lastId };
  } catch (error) {
    lastError = diagnosticError(error);
    return {
      service: { ...status, connected: false, lastError },
      state: null,
      messages: [],
      lastId: boundedSince
    };
  }
}

function actionFailure(error: unknown): LogicActionResult {
  return {
    ok: false,
    error: error instanceof Error ? error.message : "编程助手请求失败。"
  };
}

async function postAction(
  path: string,
  body?: Record<string, unknown>,
  timeoutMs = 10_000
): Promise<LogicActionResult> {
  try {
    const port = await findPort();
    if (port === null) return { ok: false, error: "编程助手后台尚未连接。" };
    const result = await requestJson<{
      ok?: unknown;
      reply?: unknown;
      error?: unknown;
    }>(
      port,
      path,
      {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined
      },
      timeoutMs
    );
    if (result.ok !== true) {
      return {
        ok: false,
        error:
          typeof result.error === "string" ? result.error : "编程助手拒绝了请求。"
      };
    }
    return {
      ok: true,
      reply: typeof result.reply === "string" ? result.reply : undefined
    };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function chatWithLogic(text: string): Promise<LogicActionResult> {
  const content = text.trim();
  if (!content) return { ok: false, error: "消息不能为空。" };
  if (content.length > 6_000) {
    return { ok: false, error: "单条消息不能超过 6000 个字符。" };
  }
  return postAction("/api/chat", { text: content }, 55_000);
}

export async function setLogicQuiet(quiet: boolean): Promise<LogicActionResult> {
  return postAction(quiet ? "/api/quiet" : "/api/talk");
}

export async function stopLogicAssistant(): Promise<LogicActionResult> {
  return postAction("/api/safeword");
}

export async function requestLogicAway(
  reason: string
): Promise<LogicActionResult> {
  if (reason.length > 500) {
    return { ok: false, error: "离开理由不能超过 500 个字符。" };
  }
  return postAction("/api/away", { reason: reason.trim() });
}

export async function returnFromLogicAway(): Promise<LogicActionResult> {
  return postAction("/api/back");
}

export async function getLogicTruth(): Promise<LogicTruth | null> {
  try {
    const port = await findPort();
    if (port === null) return null;
    return logicTruthSchema.parse(
      await requestJson<unknown>(port, "/api/truth", {}, 5_000)
    );
  } catch (error) {
    lastError = diagnosticError(error);
    return null;
  }
}

export async function openLogicPanel(): Promise<void> {
  const port = await findPort();
  if (port === null) throw new Error("编程助手后台尚未连接。");
  await shell.openExternal(`http://127.0.0.1:${port}/`);
}

export async function saveLogicRoot(rootPath: string): Promise<void> {
  const value = rootPath.trim();
  if (!isAbsolute(value)) throw new Error("编程助手路径必须是绝对路径。");
  await access(join(value, "app.py"));
  await access(join(value, "config.ini"));
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(
    settingsPath(),
    `${JSON.stringify({ rootPath: value }, null, 2)}\n`,
    "utf8"
  );
  lastError = null;
}

export async function shutdownLogicService(): Promise<void> {
  await stopOwnedProcess();
}

export async function logLogicDiagnostics(): Promise<string> {
  return outputTail.slice(-4_000);
}
