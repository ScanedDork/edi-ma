import { useCallback, useEffect, useRef, useState } from "react";
import type { MediaItem } from "@/lib/media";
import { formatTime } from "@/lib/ffmpeg-client";
import { Waveform } from "./Waveform";

interface Props {
  item: MediaItem | null;
  onTimeChange?: (t: number) => void;
}

export function Preview({ item, onTimeChange }: Props) {
  const vRef = useRef<HTMLVideoElement>(null);
  const aRef = useRef<HTMLAudioElement>(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);

  const updateT = useCallback((n: number) => {
    setT(n);
    onTimeChange?.(n);
  }, [onTimeChange]);

  useEffect(() => {
    setT(0);
    setPlaying(false);
    setDur(item?.duration ?? 0);
    onTimeChange?.(0);
  }, [item?.id, onTimeChange]);

  const togglePlay = useCallback(() => {
    if (!item) return;
    const el = item.kind === "video" ? vRef.current : item.kind === "audio" ? aRef.current : null;
    if (!el) return;
    if (el.paused) { void el.play(); setPlaying(true); }
    else { el.pause(); setPlaying(false); }
  }, [item]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement;
      if (tgt && /input|textarea|select/i.test(tgt.tagName)) return;
      if (e.code === "Space") { e.preventDefault(); togglePlay(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay]);

  if (!item) {
    return (
      <div className="brutal-box bg-card aspect-video flex items-center justify-center">
        <div className="text-center">
          <div className="text-7xl font-black mb-2">▶</div>
          <p className="font-mono text-sm text-muted-foreground uppercase">
            Select media to preview
          </p>
        </div>
      </div>
    );
  }

  const seek = (n: number) => {
    const el = item.kind === "video" ? vRef.current : item.kind === "audio" ? aRef.current : null;
    if (el) el.currentTime = n;
    updateT(n);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="brutal-box bg-foreground aspect-video relative overflow-hidden flex items-center justify-center">
        {item.kind === "video" && (
          <video
            ref={vRef}
            src={item.url}
            className="max-w-full max-h-full"
            onTimeUpdate={(e) => updateT(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setDur(e.currentTarget.duration)}
            onEnded={() => setPlaying(false)}
            controls={false}
          />
        )}
        {item.kind === "image" && (
          <img src={item.url} alt={item.name} className="max-w-full max-h-full object-contain" />
        )}
        {item.kind === "audio" && (
          <div className="text-background text-center p-8">
            <div className="text-8xl font-black mb-4">♪</div>
            <p className="font-mono">{item.name}</p>
            <audio
              ref={aRef}
              src={item.url}
              onTimeUpdate={(e) => updateT(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => setDur(e.currentTarget.duration)}
              onEnded={() => setPlaying(false)}
              className="hidden"
            />
          </div>
        )}
      </div>

      {item.kind !== "image" && (
        <Waveform item={item} playhead={t} />
      )}

      {item.kind !== "image" && (
        <div className="brutal-box-sm bg-card p-3 flex items-center gap-2">
          <button
            onClick={() => {
              const el = item.kind === "video" ? vRef.current : aRef.current;
              if (el && el.paused) { void el.play(); setPlaying(true); }
            }}
            disabled={playing}
            title="Play (SPACE)"
            className="brutal-btn bg-brutal-lime px-3 py-2 font-black disabled:opacity-40"
          >
            ▶
          </button>
          <button
            onClick={() => {
              const el = item.kind === "video" ? vRef.current : aRef.current;
              if (el && !el.paused) { el.pause(); setPlaying(false); }
            }}
            disabled={!playing}
            title="Pause (SPACE)"
            className="brutal-btn bg-brutal-yellow px-3 py-2 font-black disabled:opacity-40"
          >
            ❚❚
          </button>
          <button
            onClick={() => {
              const el = item.kind === "video" ? vRef.current : aRef.current;
              if (el) { el.pause(); el.currentTime = 0; setPlaying(false); updateT(0); }
            }}
            title="Stop & rewind"
            className="brutal-btn bg-brutal-pink px-3 py-2 font-black"
          >
            ■
          </button>
          <span className="font-mono text-xs tabular-nums w-20">{formatTime(t).slice(3)}</span>
          <input
            type="range"
            min={0}
            max={dur || 0}
            step={0.01}
            value={t}
            onChange={(e) => seek(parseFloat(e.target.value))}
            className="flex-1 h-2 accent-foreground"
          />
          <span className="font-mono text-xs tabular-nums w-20 text-right">
            {formatTime(dur).slice(3)}
          </span>
        </div>
      )}
    </div>
  );
}
