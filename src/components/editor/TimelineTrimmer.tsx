import { useCallback, useEffect, useRef, useState } from "react";
import { formatTime } from "@/lib/ffmpeg-client";

interface Props {
  duration: number;
  start: number;
  end: number;
  playhead?: number;
  onChange: (start: number, end: number) => void;
}

type Drag = null | "start" | "end" | "range";

export function TimelineTrimmer({ duration, start, end, playhead = 0, onChange }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ kind: Drag; offset: number; baseStart: number; baseEnd: number }>({
    kind: null, offset: 0, baseStart: 0, baseEnd: 0,
  });
  const [, force] = useState(0);

  const dur = Math.max(0.001, duration);
  const pct = (t: number) => `${(Math.max(0, Math.min(dur, t)) / dur) * 100}%`;

  const posToTime = useCallback((clientX: number) => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const r = (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(dur, r * dur));
  }, [dur]);

  const onPointerDown = (kind: Exclude<Drag, null>) => (e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { kind, offset: posToTime(e.clientX), baseStart: start, baseEnd: end };
    force((n) => n + 1);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d.kind) return;
    const t = posToTime(e.clientX);
    const minGap = Math.max(0.1, dur * 0.005);
    if (d.kind === "start") {
      onChange(Math.min(t, end - minGap), end);
    } else if (d.kind === "end") {
      onChange(start, Math.max(t, start + minGap));
    } else if (d.kind === "range") {
      const delta = t - d.offset;
      const len = d.baseEnd - d.baseStart;
      let ns = d.baseStart + delta;
      let ne = d.baseEnd + delta;
      if (ns < 0) { ns = 0; ne = len; }
      if (ne > dur) { ne = dur; ns = dur - len; }
      onChange(ns, ne);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    dragRef.current = { kind: null, offset: 0, baseStart: 0, baseEnd: 0 };
    try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };

  useEffect(() => { force((n) => n + 1); }, [duration]);

  return (
    <div className="flex flex-col gap-2 select-none">
      <div className="flex items-center justify-between font-mono text-[10px] uppercase">
        <span className="font-black">IN {formatTime(start).slice(3)}</span>
        <span className="opacity-60">{(end - start).toFixed(2)}s</span>
        <span className="font-black">OUT {formatTime(end).slice(3)}</span>
      </div>
      <div
        ref={trackRef}
        className="relative h-14 brutal-box-sm bg-foreground touch-none cursor-crosshair"
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {/* selected range */}
        <div
          className="absolute top-0 bottom-0 bg-brutal-yellow border-x-2 border-foreground cursor-grab active:cursor-grabbing"
          style={{ left: pct(start), width: `calc(${pct(end)} - ${pct(start)})` }}
          onPointerDown={onPointerDown("range")}
        >
          <div className="absolute inset-0 flex items-center justify-center font-black text-[10px] pointer-events-none">
            DRAG
          </div>
        </div>

        {/* playhead */}
        {playhead > 0 && (
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-brutal-pink pointer-events-none"
            style={{ left: pct(playhead) }}
          >
            <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-brutal-pink rotate-45" />
          </div>
        )}

        {/* handles */}
        <button
          aria-label="Trim start"
          className="absolute top-0 bottom-0 w-3 -ml-1.5 bg-brutal-lime border-2 border-foreground cursor-ew-resize touch-none"
          style={{ left: pct(start) }}
          onPointerDown={onPointerDown("start")}
        />
        <button
          aria-label="Trim end"
          className="absolute top-0 bottom-0 w-3 -ml-1.5 bg-brutal-lime border-2 border-foreground cursor-ew-resize touch-none"
          style={{ left: pct(end) }}
          onPointerDown={onPointerDown("end")}
        />
      </div>
      <div className="flex justify-between font-mono text-[9px] opacity-60">
        <span>0:00</span>
        <span>{formatTime(dur).slice(3)}</span>
      </div>
    </div>
  );
}
