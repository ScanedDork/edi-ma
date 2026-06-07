import { get, set, del } from "idb-keyval";
import type { MediaItem } from "./media";
import { createMediaItem } from "./media";

// Edi ma supports three storage backends so the app stays useful across
// privacy modes, throwaway sessions, and self-hosted multi-device setups.
//
//   "memory"    – nothing is persisted. Reloading clears the library.
//   "indexeddb" – default. Library is cached locally in the browser.
//   "server"    – Library blobs live on a user-supplied REST endpoint.
//                 Protocol (all routes optional, additive):
//                   GET    {base}/library           → StoredMeta[]
//                   GET    {base}/blob/{id}         → raw bytes
//                   PUT    {base}/blob/{id}         → body = raw bytes
//                            headers: x-name, x-created-at, content-type
//                   DELETE {base}/library           → clear all
//                 Auth header (optional) is sent as `Authorization: Bearer …`.

export type StorageMode = "memory" | "indexeddb" | "server";

export interface StorageConfig {
  mode: StorageMode;
  serverUrl?: string;
  serverToken?: string;
}

const KEY = "edima-library-v1";
const SETTINGS_KEY = "edima.storage";
const MAX_TOTAL_BYTES = 500 * 1024 * 1024; // 500MB cap (IDB only)

interface StoredItem {
  id: string;
  name: string;
  blob: Blob;
  createdAt: number;
}

interface StoredMeta {
  id: string;
  name: string;
  createdAt: number;
}

// ---------- settings ----------

export function loadStorageConfig(): StorageConfig {
  if (typeof window === "undefined") return { mode: "indexeddb" };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { mode: "indexeddb" };
    const cfg = JSON.parse(raw) as StorageConfig;
    if (cfg.mode !== "memory" && cfg.mode !== "indexeddb" && cfg.mode !== "server") {
      return { mode: "indexeddb" };
    }
    return cfg;
  } catch {
    return { mode: "indexeddb" };
  }
}

export function saveStorageConfig(cfg: StorageConfig): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg)); } catch { /* noop */ }
}

// ---------- public API ----------

export async function saveLibrary(items: MediaItem[], cfg: StorageConfig = loadStorageConfig()): Promise<void> {
  if (cfg.mode === "memory") return;
  if (cfg.mode === "server" && cfg.serverUrl) return saveLibraryServer(items, cfg);
  return saveLibraryIDB(items);
}

export async function loadLibrary(cfg: StorageConfig = loadStorageConfig()): Promise<MediaItem[]> {
  if (cfg.mode === "memory") return [];
  if (cfg.mode === "server" && cfg.serverUrl) return loadLibraryServer(cfg);
  return loadLibraryIDB();
}

export async function clearLibrary(cfg: StorageConfig = loadStorageConfig()): Promise<void> {
  if (cfg.mode === "memory") return;
  if (cfg.mode === "server" && cfg.serverUrl) {
    try {
      await fetch(joinUrl(cfg.serverUrl, "library"), { method: "DELETE", headers: authHeaders(cfg) });
    } catch { /* noop */ }
    return;
  }
  try { await del(KEY); } catch { /* noop */ }
}

// ---------- IndexedDB backend ----------

async function saveLibraryIDB(items: MediaItem[]): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    let total = 0;
    const stored: StoredItem[] = [];
    for (const it of items) {
      total += it.blob.size;
      if (total > MAX_TOTAL_BYTES) break;
      stored.push({ id: it.id, name: it.name, blob: it.blob, createdAt: it.createdAt });
    }
    await set(KEY, stored);
  } catch { /* quota errors are non-fatal */ }
}

async function loadLibraryIDB(): Promise<MediaItem[]> {
  if (typeof indexedDB === "undefined") return [];
  try {
    const stored = (await get<StoredItem[]>(KEY)) ?? [];
    const items: MediaItem[] = [];
    for (const s of stored) {
      const item = await createMediaItem(s.blob, s.name);
      item.id = s.id;
      item.createdAt = s.createdAt;
      items.push(item);
    }
    return items;
  } catch { return []; }
}

// ---------- Server backend ----------

function joinUrl(base: string, path: string): string {
  return base.replace(/\/+$/, "") + "/" + path.replace(/^\/+/, "");
}

function authHeaders(cfg: StorageConfig): Record<string, string> {
  return cfg.serverToken ? { Authorization: `Bearer ${cfg.serverToken}` } : {};
}

async function saveLibraryServer(items: MediaItem[], cfg: StorageConfig): Promise<void> {
  const base = cfg.serverUrl!;
  // Upload each blob with its metadata. The server stores raw bytes keyed by id.
  await Promise.all(items.map(async (it) => {
    try {
      await fetch(joinUrl(base, `blob/${encodeURIComponent(it.id)}`), {
        method: "PUT",
        headers: {
          ...authHeaders(cfg),
          "content-type": it.blob.type || "application/octet-stream",
          "x-name": encodeURIComponent(it.name),
          "x-created-at": String(it.createdAt),
        },
        body: it.blob,
      });
    } catch { /* noop */ }
  }));
}

async function loadLibraryServer(cfg: StorageConfig): Promise<MediaItem[]> {
  const base = cfg.serverUrl!;
  try {
    const res = await fetch(joinUrl(base, "library"), { headers: authHeaders(cfg) });
    if (!res.ok) return [];
    const meta = (await res.json()) as StoredMeta[];
    const items: MediaItem[] = [];
    for (const m of meta) {
      const r = await fetch(joinUrl(base, `blob/${encodeURIComponent(m.id)}`), { headers: authHeaders(cfg) });
      if (!r.ok) continue;
      const blob = await r.blob();
      const item = await createMediaItem(blob, m.name);
      item.id = m.id;
      item.createdAt = m.createdAt;
      items.push(item);
    }
    return items;
  } catch { return []; }
}
