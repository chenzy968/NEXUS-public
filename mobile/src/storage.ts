import { Capacitor, registerPlugin } from "@capacitor/core";
import {
  recordKey,
  type ReplicaRecord,
  type ReplicaConflict,
} from "../../src/shared/replica";
interface NativeStorage {
  load(): Promise<{
    records: ReplicaRecord[];
    conflicts: ReplicaConflict[];
    meta: Record<string, unknown>;
  }>;
  write(input: {
    records?: ReplicaRecord[];
    conflicts?: ReplicaConflict[];
    meta?: Record<string, unknown>;
  }): Promise<void>;
  getSecret(input: { key: string }): Promise<{ value: string | null }>;
  setSecret(input: { key: string; value: string | null }): Promise<void>;
  putImage(input: { id: string; dataUrl: string }): Promise<void>;
  getImage(input: { id: string }): Promise<{ dataUrl: string | null }>;
  exportMarkdown(input: { name: string; content: string }): Promise<void>;
}
const native = registerPlugin<NativeStorage>("NexusStorage");
const secrets = new Map<string, string>();
let database: Promise<IDBDatabase> | undefined;
function db() {
  if (!database)
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("nexus-mobile-v1", 1);
      request.onupgradeneeded = () => {
        for (const name of ["records", "meta", "conflicts", "images"])
          if (!request.result.objectStoreNames.contains(name))
            request.result.createObjectStore(name);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  return database;
}
async function readAll(name: string) {
  const database = await db();
  return new Promise<any[]>((resolve, reject) => {
    const request = database.transaction(name).objectStore(name).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export const storage = {
  async load() {
    if (Capacitor.isNativePlatform()) return native.load();
    const [records, conflicts, meta] = await Promise.all([
      readAll("records"),
      readAll("conflicts"),
      readAll("meta"),
    ]);
    return {
      records,
      conflicts,
      meta: Object.fromEntries(meta.map((entry) => [entry.key, entry.value])),
    };
  },
  async write(input: {
    records?: ReplicaRecord[];
    conflicts?: ReplicaConflict[];
    meta?: Record<string, unknown>;
  }) {
    if (Capacitor.isNativePlatform()) return native.write(input);
    const database = await db();
    return new Promise<void>((resolve, reject) => {
      const tx = database.transaction(
        ["records", "conflicts", "meta"],
        "readwrite",
      );
      for (const record of input.records ?? [])
        tx.objectStore("records").put(record, recordKey(record));
      if (input.conflicts) {
        tx.objectStore("conflicts").clear();
        for (const conflict of input.conflicts)
          tx.objectStore("conflicts").put(
            conflict,
            conflict.key + JSON.stringify(conflict.remote.clock),
          );
      }
      for (const [key, value] of Object.entries(input.meta ?? {}))
        tx.objectStore("meta").put({ key, value }, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  },
  async secret(key: string) {
    return Capacitor.isNativePlatform()
      ? (await native.getSecret({ key })).value
      : (secrets.get(key) ?? null);
  },
  async setSecret(key: string, value: string | null) {
    if (Capacitor.isNativePlatform()) return native.setSecret({ key, value });
    if (value === null) secrets.delete(key);
    else secrets.set(key, value);
  },
  async putImage(id: string, dataUrl: string) {
    if (Capacitor.isNativePlatform()) return native.putImage({ id, dataUrl });
    const database = await db();
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction("images", "readwrite");
      tx.objectStore("images").put(dataUrl, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
  async image(id: string): Promise<string | null> {
    if (Capacitor.isNativePlatform())
      return (await native.getImage({ id })).dataUrl;
    const database = await db();
    return new Promise((resolve, reject) => {
      const request = database
        .transaction("images")
        .objectStore("images")
        .get(id);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  },
  async exportMarkdown(name: string, content: string) {
    if (Capacitor.isNativePlatform())
      return native.exportMarkdown({ name, content });
    const url = URL.createObjectURL(
        new Blob([content], { type: "text/markdown;charset=utf-8" }),
      ),
      link = document.createElement("a");
    link.href = url;
    link.download = name.replace(/[<>:"/\\|?*]/g, "_") + ".md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
