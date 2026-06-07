import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";

let ffmpegInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;
const statusListeners = new Set<(s: FFStatus) => void>();
let currentStatus: FFStatus = "idle";

export type FFStatus = "idle" | "loading" | "ready" | "running" | "error";

function setStatus(s: FFStatus) {
  currentStatus = s;
  statusListeners.forEach((fn) => { try { fn(s); } catch { /* noop */ } });
}

export function getStatus(): FFStatus { return currentStatus; }
export function isLoaded(): boolean { return ffmpegInstance !== null; }
export function onStatus(fn: (s: FFStatus) => void): () => void {
  statusListeners.add(fn);
  fn(currentStatus);
  return () => statusListeners.delete(fn);
}

/** Terminate the running ffmpeg instance — cancels the in-flight op. The next
 *  getFFmpeg() call will spin up a fresh worker. */
export function cancelFFmpeg(): boolean {
  if (!ffmpegInstance) return false;
  try { ffmpegInstance.terminate(); } catch { /* noop */ }
  ffmpegInstance = null;
  loadPromise = null;
  activeLog?.("Cancelled.");
  activeProgress?.(0);
  setStatus("idle");
  return true;
}

const CORE_VERSION = "0.12.6";
// Multithreaded core needs SharedArrayBuffer → cross-origin isolation.
// Falls back to single-thread automatically when SAB is absent.
const HAS_SAB = typeof globalThis !== "undefined"
  && typeof (globalThis as { SharedArrayBuffer?: unknown }).SharedArrayBuffer !== "undefined"
  && typeof (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === "boolean"
  && (globalThis as { crossOriginIsolated: boolean }).crossOriginIsolated === true;
const CORE_PKG = HAS_SAB ? "@ffmpeg/core-mt" : "@ffmpeg/core";
const BASE_URL = `https://unpkg.com/${CORE_PKG}@${CORE_VERSION}/dist/esm`;
export function isMultithreaded(): boolean { return HAS_SAB; }


export type LogHandler = (msg: string) => void;
export type ProgressHandler = (ratio: number) => void;

// Active handlers — replaceable per-operation so listeners don't accumulate.
let activeLog: LogHandler | null = null;
let activeProgress: ProgressHandler | null = null;

export function setActiveHandlers(log: LogHandler | null, progress: ProgressHandler | null) {
  activeLog = log;
  activeProgress = progress;
}

/** Fetch a remote asset with progress reporting and turn it into a blob URL. */
async function fetchToBlobURL(
  url: string,
  mime: string,
  onChunk: (loaded: number, total: number) => void
): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body!.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      onChunk(loaded, total);
    }
  }
  const blob = new Blob(chunks as BlobPart[], { type: mime });
  return URL.createObjectURL(blob);
}

export async function getFFmpeg(onLog?: LogHandler, onProgress?: ProgressHandler): Promise<FFmpeg> {
  if (onLog !== undefined) activeLog = onLog;
  if (onProgress !== undefined) activeProgress = onProgress;

  if (ffmpegInstance) { setStatus("ready"); return ffmpegInstance; }
  if (loadPromise) return loadPromise;
  setStatus("loading");

  loadPromise = (async () => {
    const ff = new FFmpeg();
    const recentLogs: string[] = [];
    // Single, persistent listeners that delegate to the active handler.
    ff.on("log", ({ message }) => {
      recentLogs.push(message);
      if (recentLogs.length > 30) recentLogs.shift();
      activeLog?.(message);
    });
    ff.on("progress", ({ progress }) => {
      const p = Math.min(1, Math.max(0, Number(progress) || 0));
      activeProgress?.(p);
    });

    activeLog?.(`Downloading FFmpeg ${HAS_SAB ? "MT (multithread)" : "ST (single-thread)"} core (~31MB, one time)…`);
    activeProgress?.(0.01);

    try {
      const tasks: Array<Promise<string>> = [
        fetchToBlobURL(`${BASE_URL}/ffmpeg-core.js`, "text/javascript", (l, t) => {
          if (t) {
            const r = l / t;
            activeProgress?.(Math.min(0.4, r * 0.4));
            activeLog?.(`Core JS ${(r * 100).toFixed(0)}%`);
          }
        }),
        fetchToBlobURL(`${BASE_URL}/ffmpeg-core.wasm`, "application/wasm", (l, t) => {
          if (t) {
            const r = l / t;
            activeProgress?.(0.4 + Math.min(0.45, r * 0.45));
            activeLog?.(`Core WASM ${(r * 100).toFixed(0)}%`);
          }
        }),
      ];
      if (HAS_SAB) {
        tasks.push(
          fetchToBlobURL(`${BASE_URL}/ffmpeg-core.worker.js`, "text/javascript", (l, t) => {
            if (t) activeLog?.(`Worker ${((l / t) * 100).toFixed(0)}%`);
          }),
        );
      }
      const [coreURL, wasmURL, workerURL] = await Promise.all(tasks);

      activeLog?.("Initializing FFmpeg engine…");
      const ok = await ff.load(
        workerURL ? { coreURL, wasmURL, workerURL } : { coreURL, wasmURL },
      );
      if (ok === false) {
        throw new Error("ff.load() returned false");
      }
      activeLog?.(`FFmpeg ready (${HAS_SAB ? "multithread" : "single-thread"}).`);
      activeProgress?.(1);
      ffmpegInstance = ff;
      setStatus("ready");
      return ff;
    } catch (err) {
      const detail = recentLogs.slice(-6).join(" | ");
      const base = err instanceof Error ? err.message : String(err);
      setStatus("error");
      throw new Error(`FFmpeg load failed: ${base}${detail ? ` — ${detail}` : ""}`);
    }
  })();


  try {
    return await loadPromise;
  } catch (err) {
    // Allow a retry on next call if load failed.
    loadPromise = null;
    throw err;
  }
}

export { fetchFile };

export async function readOutput(ff: FFmpeg, name: string, mime: string): Promise<Blob> {
  const data = (await ff.readFile(name)) as Uint8Array;
  return new Blob([data.buffer as ArrayBuffer], { type: mime });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) seconds = 0;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 100);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(2, "0")}`;
}

export function ffTime(seconds: number): string {
  return formatTime(seconds);
}
