import { useCallback, useEffect, useRef, useState } from "react";
import type { MediaItem } from "@/lib/media";

interface Props {
  item: MediaItem;
  value: { x: number; y: number; w: number; h: number };
  onChange: (v: { x: number; y: number; w: number; h: number }) => void;
}

type Handle = "nw" | "ne" | "sw" | "se" | "move" | null;

export function CropOverlay({ item, value, onChange }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<HTMLImageElement | HTMLVideoElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const drag = useRef<{ kind: Handle; sx: number; sy: number; base: typeof value }>({
    kind: null, sx: 0, sy: 0, base: value,
  });

  const srcW = item.width ?? 1;
  const srcH = item.height ?? 1;

  const measure = useCallback(() => {
    const m = mediaRef.current;
    if (!m) return;
    setBox({ w: m.clientWidth, h: m.clientHeight });
  }, []);

  useEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (mediaRef.current) ro.observe(mediaRef.current);
    return () => ro.disconnect();
  }, [measure, item.id]);

  const toSrc = useCallback((dx: number, dy: number) => {
    if (!box) return { dx: 0, dy: 0 };
    return { dx: (dx / box.w) * srcW, dy: (dy / box.h) * srcH };
  }, [box, srcW, srcH]);

  const onDown = (kind: Exclude<Handle, null>) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, sx: e.clientX, sy: e.clientY, base: { ...value } };
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d.kind) return;
    const { dx, dy } = toSrc(e.clientX - d.sx, e.clientY - d.sy);
    const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
    let { x, y, w, h } = d.base;
    if (d.kind === "move") {
      x = clamp(d.base.x + dx, 0, srcW - w);
      y = clamp(d.base.y + dy, 0, srcH - h);
    } else {
      const min = 20;
      if (d.kind === "nw") { x = clamp(d.base.x + dx, 0, d.base.x + d.base.w - min); w = d.base.w - (x - d.base.x); y = clamp(d.base.y + dy, 0, d.base.y + d.base.h - min); h = d.base.h - (y - d.base.y); }
      if (d.kind === "ne") { w = clamp(d.base.w + dx, min, srcW - d.base.x); y = clamp(d.base.y + dy, 0, d.base.y + d.base.h - min); h = d.base.h - (y - d.base.y); }
      if (d.kind === "sw") { x = clamp(d.base.x + dx, 0, d.base.x + d.base.w - min); w = d.base.w - (x - d.base.x); h = clamp(d.base.h + dy, min, srcH - d.base.y); }
      if (d.kind === "se") { w = clamp(d.base.w + dx, min, srcW - d.base.x); h = clamp(d.base.h + dy, min, srcH - d.base.y); }
    }
    onChange({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
  };

  const onUp = (e: React.PointerEvent) => {
    drag.current.kind = null;
    try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };

  const left = box ? (value.x / srcW) * box.w : 0;
  const top = box ? (value.y / srcH) * box.h : 0;
  const w = box ? (value.w / srcW) * box.w : 0;
  const h = box ? (value.h / srcH) * box.h : 0;

  return (
    <div ref={wrapRef} className="relative inline-block max-w-full" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      {item.kind === "video" ? (
        <video ref={mediaRef as React.RefObject<HTMLVideoElement>} src={item.url} className="block max-w-full max-h-[260px] bg-foreground" muted onLoadedMetadata={measure} />
      ) : (
        <img ref={mediaRef as React.RefObject<HTMLImageElement>} src={item.url} alt={item.name} className="block max-w-full max-h-[260px] bg-foreground" onLoad={measure} />
      )}
      {box && (
        <>
          {/* dim outside */}
          <div className="absolute inset-0 pointer-events-none" style={{
            background: `linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,.55))`,
            clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${left}px ${top}px, ${left}px ${top + h}px, ${left + w}px ${top + h}px, ${left + w}px ${top}px, ${left}px ${top}px)`,
          }} />
          {/* crop rectangle */}
          <div
            className="absolute border-2 border-brutal-yellow cursor-move"
            style={{ left, top, width: w, height: h, boxShadow: "0 0 0 1px #000" }}
            onPointerDown={onDown("move")}
          >
            {(["nw", "ne", "sw", "se"] as const).map((c) => (
              <button
                key={c}
                aria-label={`Resize ${c}`}
                className="absolute w-3 h-3 bg-brutal-yellow border border-foreground"
                style={{
                  left: c.endsWith("w") ? -6 : "auto",
                  right: c.endsWith("e") ? -6 : "auto",
                  top: c.startsWith("n") ? -6 : "auto",
                  bottom: c.startsWith("s") ? -6 : "auto",
                  cursor: c === "nw" || c === "se" ? "nwse-resize" : "nesw-resize",
                }}
                onPointerDown={onDown(c)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
