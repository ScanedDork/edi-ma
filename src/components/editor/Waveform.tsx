import { useEffect, useRef, useState } from "react";
import type { MediaItem } from "@/lib/media";

interface Props {
  item: MediaItem;
  playhead?: number;
  height?: number;
}

/**
 * Decodes the audio track of a video/audio MediaItem with Web Audio API and
 * renders a brutalist waveform on a canvas. Cached per-item via dataset attr.
 */
export function Waveform({ item, playhead = 0, height = 64 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "empty" | "error">("loading");

  // Decode audio peaks for the given item
  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setPeaks(null);
    (async () => {
      try {
        const buf = await item.blob.arrayBuffer();
        const Ctor =
          (window.AudioContext as typeof AudioContext | undefined) ||
          ((window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext);
        if (!Ctor) { setStatus("error"); return; }
        const ac = new Ctor();
        let audio: AudioBuffer;
        try {
          audio = await ac.decodeAudioData(buf.slice(0));
        } catch {
          if (!cancelled) setStatus("empty");
          await ac.close();
          return;
        }
        const ch = audio.getChannelData(0);
        const BUCKETS = 600;
        const step = Math.max(1, Math.floor(ch.length / BUCKETS));
        const out = new Float32Array(BUCKETS);
        for (let i = 0; i < BUCKETS; i++) {
          let max = 0;
          const start = i * step;
          const end = Math.min(ch.length, start + step);
          for (let j = start; j < end; j++) {
            const v = Math.abs(ch[j]);
            if (v > max) max = v;
          }
          out[i] = max;
        }
        await ac.close();
        if (cancelled) return;
        setPeaks(out);
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => { cancelled = true; };
  }, [item.id, item.blob]);

  // Draw whenever peaks or playhead change
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !peaks) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = height;
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    const barW = w / peaks.length;
    ctx.fillStyle = "#d4ff00";
    for (let i = 0; i < peaks.length; i++) {
      const bh = Math.max(1, peaks[i] * h);
      ctx.fillRect(i * barW, (h - bh) / 2, Math.max(1, barW - 0.5), bh);
    }
    // Playhead
    const dur = item.duration || 0;
    if (dur > 0) {
      const x = Math.min(w, Math.max(0, (playhead / dur) * w));
      ctx.fillStyle = "#ff2e88";
      ctx.fillRect(x - 1, 0, 2, h);
    }
  }, [peaks, playhead, height, item.duration]);

  return (
    <div className="brutal-box-sm bg-foreground p-1 relative">
      <canvas ref={canvasRef} style={{ width: "100%", height }} className="block" />
      {status !== "ready" && (
        <div className="absolute inset-0 flex items-center justify-center font-mono text-[10px] uppercase text-brutal-yellow pointer-events-none">
          {status === "loading" && "Decoding audio…"}
          {status === "empty" && "No audio track"}
          {status === "error" && "Waveform unavailable"}
        </div>
      )}
    </div>
  );
}
