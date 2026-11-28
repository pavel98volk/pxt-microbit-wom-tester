import type { ProjectFiles } from "../analyzer/types.ts";

export const DEFAULT_IDB_NAME = "__pxt_idb_workspace_microbit_v9";

interface IdbHeaderRecord {
  id: string;
  name?: string;
  modificationTime?: number;
  recentUse?: number;
  isDeleted?: boolean;
}

interface IdbTextRecord {
  id: string;
  files?: Record<string, string>;
}

/**
 * Resolves the active MakeCode IndexedDB database name from `editorWin.pxt`
 * when available, falling back to `__pxt_idb_workspace_microbit_v9`.
 */
export function resolveWorkspaceDbName(editorWin?: Window | null): string {
  try {
    const pxt = (editorWin as unknown as { pxt?: Record<string, unknown> } | null)?.pxt;
    const storage = pxt?.storage as { storageId?: () => string } | undefined;
    const appTarget = pxt?.appTarget as {
      versions?: { target?: string };
      appTheme?: { browserDbPrefixes?: Record<string, string> };
    } | undefined;

    const storageId = storage?.storageId?.();
    const targetVer = appTarget?.versions?.target ?? "";
    const major = targetVer.split(".")[0];
    const prefix = major ? appTarget?.appTheme?.browserDbPrefixes?.[major] : undefined;
    if (storageId && prefix) {
      return `__pxt_idb_workspace_${storageId}_${prefix}`;
    }
  } catch {
    // Fallback below
  }
  return DEFAULT_IDB_NAME;
}

async function databaseExists(dbName: string): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  if (typeof indexedDB.databases === "function") {
    try {
      const list = await indexedDB.databases();
      return list.some((entry) => entry.name === dbName);
    } catch {
      // Fall through to open-with-abort check
    }
  }
  return true;
}

function openExistingDb(dbName: string): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }

    let abortedUpgrade = false;
    const req = indexedDB.open(dbName);

    req.onupgradeneeded = () => {
      // Never create an empty DB before MakeCode initializes its own schema.
      abortedUpgrade = true;
      try {
        req.transaction?.abort();
      } catch {
        // ignore
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      if (abortedUpgrade) {
        db.close();
        resolve(null);
        return;
      }
      resolve(db);
    };

    req.onerror = () => {
      resolve(null);
    };
  });
}

function getAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve) => {
    if (!db.objectStoreNames.contains(storeName)) {
      resolve([]);
      return;
    }
    try {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function getByIdFromStore<T>(db: IDBDatabase, storeName: string, id: string): Promise<T | null> {
  return new Promise((resolve) => {
    if (!db.objectStoreNames.contains(storeName)) {
      resolve(null);
      return;
    }
    try {
      const tx = db.transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Snapshots all existing project IDs in IndexedDB `"headers"` BEFORE mounting `#editor-frame`.
 */
export async function snapshotHeaderIds(dbName: string = DEFAULT_IDB_NAME): Promise<Set<string>> {
  const exists = await databaseExists(dbName);
  if (!exists) return new Set();

  const db = await openExistingDb(dbName);
  if (!db) return new Set();

  try {
    const headers = await getAllFromStore<IdbHeaderRecord>(db, "headers");
    const ids = new Set<string>();
    for (const h of headers) {
      if (h && typeof h.id === "string") {
        ids.add(h.id);
      }
    }
    return ids;
  } finally {
    db.close();
  }
}

function parsePxtJson(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Reads the newly imported project's `main.ts`, `main.blocks`, and `pxt.json` from IndexedDB.
 */
export async function readProjectFromIdb(
  dbName: string,
  preExistingIds: ReadonlySet<string>,
): Promise<{ id: string; files: ProjectFiles } | null> {
  const exists = await databaseExists(dbName);
  if (!exists) return null;

  const db = await openExistingDb(dbName);
  if (!db) return null;

  try {
    const headers = await getAllFromStore<IdbHeaderRecord>(db, "headers");
    const candidates = headers
      .filter((h) => h && typeof h.id === "string" && !h.isDeleted && !preExistingIds.has(h.id))
      .sort((a, b) => (b.recentUse ?? b.modificationTime ?? 0) - (a.recentUse ?? a.modificationTime ?? 0));

    for (const header of candidates) {
      const textRec = await getByIdFromStore<IdbTextRecord>(db, "texts", header.id);
      const filesMap = textRec?.files;
      if (filesMap && (typeof filesMap["main.ts"] === "string" || typeof filesMap["main.blocks"] === "string")) {
        return {
          id: header.id,
          files: {
            mainTs: filesMap["main.ts"] ?? "",
            blocksXml: filesMap["main.blocks"] ?? "",
            pxtJson: parsePxtJson(filesMap["pxt.json"]),
          },
        };
      }
    }
    return null;
  } finally {
    db.close();
  }
}

/**
 * Deletes ONLY newly created header/text IDs (not present in `preExistingIds`),
 * leaving all of the user's real `My Projects` untouched.
 */
export async function cleanupNewProjects(
  dbName: string,
  preExistingIds: ReadonlySet<string>,
): Promise<string[]> {
  const exists = await databaseExists(dbName);
  if (!exists) return [];

  const db = await openExistingDb(dbName);
  if (!db) return [];

  try {
    const headers = await getAllFromStore<IdbHeaderRecord>(db, "headers");
    const texts = await getAllFromStore<IdbTextRecord>(db, "texts");

    const idsToDelete = new Set<string>();
    for (const h of headers) {
      if (h?.id && !preExistingIds.has(h.id)) {
        idsToDelete.add(h.id);
      }
    }
    for (const t of texts) {
      if (t?.id && !preExistingIds.has(t.id)) {
        idsToDelete.add(t.id);
      }
    }

    if (idsToDelete.size === 0) return [];

    const storeNames = ["headers", "texts"].filter((s) => db.objectStoreNames.contains(s));
    if (storeNames.length === 0) return [];

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(storeNames, "readwrite");
        for (const id of idsToDelete) {
          if (db.objectStoreNames.contains("headers")) {
            tx.objectStore("headers").delete(id);
          }
          if (db.objectStoreNames.contains("texts")) {
            tx.objectStore("texts").delete(id);
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });

    return Array.from(idsToDelete);
  } finally {
    db.close();
  }
}
