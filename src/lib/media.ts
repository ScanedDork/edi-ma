export type MediaKind = "video" | "image" | "audio";

export interface MediaItem {
  id: string;
  name: string;
  kind: MediaKind;
  blob: Blob;
  url: string;
  mime: string;
  duration?: number;
  width?: number;
  height?: number;
  createdAt: number;
}

export function detectKind(file: File | Blob, name?: string): MediaKind {
  const t = (file.type || "").toLowerCase();
  const n = (name || (file as File).name || "").toLowerCase();
  if (t.startsWith("video/") || /\.(mp4|webm|mov|mkv|avi|m4v)$/.test(n)) return "video";
  if (t.startsWith("image/") || /\.(png|jpg|jpeg|gif|webp|bmp)$/.test(n)) return "image";
  return "audio";
}

export async function createMediaItem(file: File | Blob, name?: string): Promise<MediaItem> {
  const kind = detectKind(file, name);
  const fname = name ?? (file as File).name ?? `clip-${Date.now()}`;
  const url = URL.createObjectURL(file);
  const item: MediaItem = {
    id: crypto.randomUUID(),
    name: fname,
    kind,
    blob: file,
    url,
    mime: file.type || "application/octet-stream",
    createdAt: Date.now(),
  };
  if (kind === "video" || kind === "audio") {
    item.duration = await probeDuration(url, kind);
    if (kind === "video") {
      const dims = await probeVideoDims(url);
      item.width = dims.w;
      item.height = dims.h;
    }
  } else if (kind === "image") {
    const dims = await probeImageDims(url);
    item.width = dims.w;
    item.height = dims.h;
  }
  return item;
}

function probeDuration(url: string, kind: MediaKind): Promise<number> {
  return new Promise((resolve) => {
    const el = document.createElement(kind === "video" ? "video" : "audio");
    el.preload = "metadata";
    el.src = url;
    el.onloadedmetadata = () => resolve(el.duration || 0);
    el.onerror = () => resolve(0);
  });
}
function probeVideoDims(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.src = url;
    v.onloadedmetadata = () => resolve({ w: v.videoWidth, h: v.videoHeight });
    v.onerror = () => resolve({ w: 0, h: 0 });
  });
}
function probeImageDims(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const i = new Image();
    i.src = url;
    i.onload = () => resolve({ w: i.naturalWidth, h: i.naturalHeight });
    i.onerror = () => resolve({ w: 0, h: 0 });
  });
}
