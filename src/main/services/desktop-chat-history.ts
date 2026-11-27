import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";
import { promotedChatSchema, type PromotedChat } from "../../shared/domain";

const historyFile = () => join(app.getPath("userData"), "desktop-chat-history.json");
const historySchema = promotedChatSchema.array();

export async function readPromotedChats(): Promise<PromotedChat[]> {
  try {
    return historySchema.parse(JSON.parse(await readFile(historyFile(), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}
