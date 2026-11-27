import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { assistantExecutionModeSchema, type AssistantExecutionMode } from "../../shared/assistant-execution";
import { writeJsonAtomic } from "./settings-store";

const permissionsPath = () => join(app.getPath("userData"), "assistant-execution.json");
let writes = Promise.resolve();

export async function getAssistantExecutionMode(): Promise<AssistantExecutionMode | null> {
  await writes;
  try {
    return assistantExecutionModeSchema.parse(JSON.parse(await readFile(permissionsPath(), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Unable to read assistant execution preference", error);
    return null;
  }
}

export function saveAssistantExecutionMode(input: unknown): Promise<AssistantExecutionMode> {
  const mode = assistantExecutionModeSchema.parse(input);
  const write = writes.then(() => writeJsonAtomic(permissionsPath(), mode));
  writes = write.catch(() => undefined);
  return write.then(() => mode);
}
