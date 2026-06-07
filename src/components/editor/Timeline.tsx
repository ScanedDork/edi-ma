import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { MediaItem } from "@/lib/media";
import * as Ops from "@/lib/operations";

export type LaneKind = "video" | "audio" | "text";

export interface TimelineClip {
  id: string;
  kind: LaneKind;
  start: number;       // seconds on the timeline
  duration: number;    // seconds
  mediaId?: string;    // for video/audio lanes
  text?: string;       // for text lane
  color?: string;      // overlay text color
  gain?: number;       // audio gain multiplier (audio lane only)
}

interface Props {
  library: MediaItem[];
  selected: MediaItem | null;
  clips: TimelineClip[];
  setClips: (c: TimelineClip[]) => void;
  busy: boolean;
  onRender: (out: MediaItem) => void;
  setBusy: (b: boolean) => void;
  setLog: (s: string) => void;
  setProgress: (n: number) => void;
}

const DEFAULT_PX_PER_SEC = 24;
const ZOOM_LEVELS = [12, 18, 24, 36, 54, 80];
const LANE_H = 44;
const SNAP = 0.25; // seconds

const LANE_LABEL: Record<LaneKind, string> = { video: "V1", audio: "A1", text: "T1" };
const LANE_COLOR: Record<LaneKind, string> = {
  video: "bg-brutal-cyan",
  audio: "bg-brutal-orange",
  text: "bg-brutal-yellow",
};

function uuid() { return crypto.randomUUID(); }

function snap(s: number) { return Math.max(0, Math.round(s / SNAP) * SNAP); }

export function Timeline(props: Props) {
  const { library, selected, clips, setClips, busy, onRender } = props;
  const [selId, setSelId] = useState<string | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [pxPerSec, setPxPerSec] = useState<number>(DEFAULT_PX_PER_SEC);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const zoomIn = () => {
    const i = ZOOM_LEVELS.findIndex((z) => z >= pxPerSec);
    setPxPerSec(ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, (i < 0 ? 0 : i) + 1)]);
  };
  const zoomOut = () => {
    const i = ZOOM_LEVELS.findIndex((z) => z >= pxPerSec);
    setPxPerSec(ZOOM_LEVELS[Math.max(0, (i < 0 ? ZOOM_LEVELS.length - 1 : i) - 1)]);
  };

  const duration = useMemo(() => {
    let d = 8;
    for (const c of clips) d = Math.max(d, c.start + c.duration + 2);
    return d;
  }, [clips]);

  const tickCount = Math.ceil(duration);
  const sel = clips.find((c) => c.id === selId) ?? null;

  // ── add helpers ─────────────────────────────────────
  const lastEnd = (lane: LaneKind) =>
    clips.filter((c) => c.kind === lane).reduce((m, c) => Math.max(m, c.start + c.duration), 0);

  const addFromSelected = useCallback((lane: "video" | "audio") => {
    if (!selected) { toast.error("Select media in the library first"); return; }
    if (selected.kind !== lane && !(lane === "audio" && selected.kind === "video")) {
      toast.error(`Selected media is ${selected.kind}, not ${lane}`); return;
    }
    const dur = selected.duration && selected.duration > 0 ? selected.duration : 5;
    const start = lastEnd(lane);
    const c: TimelineClip = { id: uuid(), kind: lane, start, duration: dur, mediaId: selected.id };
    setClips([...clips, c]);
    setSelId(c.id);
  }, [selected, clips, setClips]);

  const addText = useCallback(() => {
    const c: TimelineClip = {
      id: uuid(), kind: "text", start: snap(playhead), duration: 3,
      text: "TEXT", color: "yellow",
    };
    setClips([...clips, c]);
    setSelId(c.id);
  }, [clips, setClips, playhead]);

  const removeSelected = useCallback(() => {
    if (!sel) return;
    // Ripple: close the gap left by the deleted clip on the same lane.
    const gap = sel.duration;
    const lane = sel.kind;
    const cutoff = sel.start;
    setClips(
      clips
        .filter((c) => c.id !== sel.id)
        .map((c) => (c.kind === lane && c.start > cutoff ? { ...c, start: Math.max(0, c.start - gap) } : c)),
    );
    setSelId(null);
  }, [sel, clips, setClips]);

  const splitAtPlayhead = useCallback(() => {
    if (!sel) { toast.error("Select a clip to split"); return; }
    const cut = playhead;
    if (cut <= sel.start + 0.1 || cut >= sel.start + sel.duration - 0.1) {
      toast.error("Move the playhead inside the clip first"); return;
    }
    const left: TimelineClip = { ...sel, duration: cut - sel.start };
    const right: TimelineClip = { ...sel, id: uuid(), start: cut, duration: sel.start + sel.duration - cut };
    setClips([...clips.filter((c) => c.id !== sel.id), left, right]);
    setSelId(null);
    toast.success("Split");
  }, [sel, clips, setClips, playhead]);

  // ── auto-caption skeleton (silence detection) ───────
  const autoCaption = useCallback(async () => {
    if (!selected) { toast.error("Select a video in the library first"); return; }
    if (selected.kind !== "video" && selected.kind !== "audio") {
      toast.error("Select a video or audio clip"); return;
    }
    props.setBusy(true);
    props.setProgress(0);
    const toastId = toast.loading("Detecting speech segments…");
    try {
      const segs = await Ops.opDetectSpeechSegments(selected, -30, 0.5, {
        onLog: (m) => props.setLog(`[detect] ${m}`),
        onProgress: (p) => props.setProgress(p),
      });
      if (segs.length === 0) {
        toast.message("No speech segments detected", { id: toastId });
        return;
      }
      // Find the corresponding V1 clip start (so captions align on timeline)
      const v1 = clips.find((c) => c.kind === "video" && c.mediaId === selected.id);
      const offset = v1 ? v1.start : 0;
      const captionClips: TimelineClip[] = segs.map((s) => ({
        id: uuid(),
        kind: "text",
        start: snap(offset + s.start),
        duration: Math.max(0.4, s.end - s.start),
        text: s.text,
        color: "yellow",
      }));
      setClips([...clips, ...captionClips]);
      toast.success(`Added ${captionClips.length} caption${captionClips.length === 1 ? "" : "s"} — edit text inline`, { id: toastId });
    } catch (e) {
      toast.error((e as Error).message || "Detect failed", { id: toastId });
    } finally {
      props.setBusy(false);
      props.setProgress(1);
    }
  }, [selected, clips, setClips, props]);

  // ── drag ─────────────────────────────────────────────
  const dragRef = useRef<{ id: string; startX: number; orig: number } | null>(null);
  const onClipDown = (e: React.PointerEvent, c: TimelineClip) => {
    e.stopPropagation();
    setSelId(c.id);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { id: c.id, startX: e.clientX, orig: c.start };
  };
  const onClipMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const delta = (e.clientX - d.startX) / pxPerSec;
    setClips(clips.map((c) => c.id === d.id ? { ...c, start: snap(d.orig + delta) } : c));
  };
  const onClipUp = (e: React.PointerEvent) => {
    if (dragRef.current) (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    dragRef.current = null;
  };

  const onRulerClick = (e: React.MouseEvent) => {
    const r = surfaceRef.current?.getBoundingClientRect();
    if (!r) return;
    const t = Math.max(0, (e.clientX - r.left) / pxPerSec);
    setPlayhead(snap(t));
  };

  // ── render ──────────────────────────────────────────
  const handleRender = useCallback(async () => {
    const videoClips = clips
      .filter((c) => c.kind === "video" && c.mediaId)
      .sort((a, b) => a.start - b.start);
    if (videoClips.length === 0) { toast.error("Add at least one video clip"); return; }

    const sources = videoClips
      .map((c) => library.find((m) => m.id === c.mediaId))
      .filter(Boolean) as MediaItem[];

    if (sources.length !== videoClips.length) { toast.error("Some clip media is missing"); return; }

    props.setBusy(true);
    props.setProgress(0);
    const toastId = toast.loading("Rendering timeline…");
    try {
      let out: MediaItem;
      if (sources.length === 1) {
        // pass-through
        out = sources[0];
      } else {
        props.setLog("Concatenating video lane…");
        out = await Ops.opConcatMany(sources, {
          onLog: (m) => props.setLog(`[concat] ${m}`),
          onProgress: (p) => props.setProgress(p * 0.6),
        });
      }

      // Compute timeline offsets in the rendered file (which has no gaps).
      const offsets: number[] = [];
      let acc = 0;
      for (const c of videoClips) { offsets.push(acc); acc += c.duration; }
      const firstStart = videoClips[0].start;

      // Burn text clips in sequence
      const texts = clips.filter((c) => c.kind === "text" && c.text);
      for (let i = 0; i < texts.length; i++) {
        const t = texts[i];
        // map text.start (timeline) into rendered timeline = text.start - firstStart, clamped
        const renderedStart = Math.max(0, t.start - firstStart);
        const renderedEnd = Math.max(renderedStart + 0.1, renderedStart + t.duration);
        props.setLog(`Burning text ${i + 1}/${texts.length}…`);
        out = await Ops.opText(
          out, t.text!, "(w-text_w)/2", "h-text_h-60", 64, t.color || "yellow",
          renderedStart, renderedEnd,
          {
            onLog: (m) => props.setLog(`[text ${i + 1}] ${m}`),
            onProgress: (p) => props.setProgress(0.6 + (i + p) / Math.max(1, texts.length) * 0.4),
          }
        );
      }

      // Mix audio lane (A1) over the rendered video
      const audioClips = clips
        .filter((c) => c.kind === "audio" && c.mediaId)
        .sort((a, b) => a.start - b.start);
      const audioTracks = audioClips
        .map((c) => {
          const src = library.find((m) => m.id === c.mediaId);
          if (!src) return null;
          return { src, startSec: Math.max(0, c.start - firstStart), gain: c.gain ?? 1 };
        })
        .filter(Boolean) as { src: MediaItem; startSec: number; gain: number }[];

      if (audioTracks.length > 0) {
        props.setLog(`Mixing ${audioTracks.length} audio track${audioTracks.length === 1 ? "" : "s"}…`);
        out = await Ops.opMixTimelineAudio(out, audioTracks, {
          onLog: (m) => props.setLog(`[mix] ${m}`),
          onProgress: (p) => props.setProgress(0.9 + p * 0.1),
        });
      }

      onRender(out);
      props.setProgress(1);
      toast.success(
        `Rendered ${videoClips.length} video · ${audioTracks.length} audio · ${texts.length} text`,
        { id: toastId }
      );
      // suppress unused offsets warning
      void offsets;
    } catch (e) {
      toast.error((e as Error).message || "Render failed", { id: toastId });
    } finally {
      props.setBusy(false);
    }
  }, [clips, library, props, onRender]);

  const lanes: LaneKind[] = ["video", "audio", "text"];
  const surfaceWidth = duration * pxPerSec;

  return (
    <div className="brutal-box bg-card p-3 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="font-black uppercase text-sm">Timeline</h3>
        <div className="flex items-center gap-1 flex-wrap">
          <button onClick={() => addFromSelected("video")} disabled={busy} className="brutal-btn bg-brutal-cyan px-2 py-1 text-[10px] font-black uppercase">+V</button>
          <button onClick={() => addFromSelected("audio")} disabled={busy} className="brutal-btn bg-brutal-orange px-2 py-1 text-[10px] font-black uppercase">+A</button>
          <button onClick={addText} disabled={busy} className="brutal-btn bg-brutal-yellow px-2 py-1 text-[10px] font-black uppercase">+T</button>
          <button onClick={autoCaption} disabled={busy} title="Auto-detect speech segments and add caption skeleton on T1" className="brutal-btn bg-brutal-lime px-2 py-1 text-[10px] font-black uppercase">⚡ AUTO-CAP</button>
          <button onClick={splitAtPlayhead} disabled={busy || !sel} className="brutal-btn bg-card px-2 py-1 text-[10px] font-black uppercase">✂ SPLIT</button>
          <button onClick={removeSelected} disabled={busy || !sel} className="brutal-btn bg-brutal-pink px-2 py-1 text-[10px] font-black uppercase">DEL</button>
          <button onClick={() => { setClips([]); setSelId(null); }} disabled={busy || clips.length === 0} className="brutal-btn bg-card px-2 py-1 text-[10px] font-black uppercase">CLR</button>
          <span className="mx-1 opacity-40">|</span>
          <button onClick={zoomOut} disabled={pxPerSec <= ZOOM_LEVELS[0]} className="brutal-btn bg-card px-2 py-1 text-[10px] font-black uppercase" title="Zoom out">−</button>
          <span className="font-mono text-[10px] px-1">{pxPerSec}px/s</span>
          <button onClick={zoomIn} disabled={pxPerSec >= ZOOM_LEVELS[ZOOM_LEVELS.length - 1]} className="brutal-btn bg-card px-2 py-1 text-[10px] font-black uppercase" title="Zoom in">+</button>
          <button onClick={handleRender} disabled={busy || clips.length === 0} className="brutal-btn bg-foreground text-background px-3 py-1 text-[10px] font-black uppercase">▶ RENDER</button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div ref={surfaceRef} className="relative select-none" style={{ width: surfaceWidth, minWidth: "100%" }}>
          {/* ruler */}
          <div onClick={onRulerClick} className="h-5 border-b-2 border-foreground bg-background relative cursor-pointer">
            {Array.from({ length: tickCount + 1 }, (_, i) => (
              <div key={i} className="absolute top-0 bottom-0 border-l border-foreground/30 text-[9px] font-mono pl-0.5"
                style={{ left: i * pxPerSec }}>
                {i % 5 === 0 ? `${i}s` : ""}
              </div>
            ))}
          </div>

          {/* lanes */}
          {lanes.map((lane) => (
            <div key={lane} className="relative border-b border-foreground/30" style={{ height: LANE_H }}>
              <span className="absolute left-1 top-1 text-[9px] font-black uppercase opacity-60 z-10">{LANE_LABEL[lane]}</span>
              {clips.filter((c) => c.kind === lane).map((c) => {
                const m = c.mediaId ? library.find((x) => x.id === c.mediaId) : null;
                const label = c.kind === "text" ? `T: ${c.text}` : (m?.name ?? "?");
                return (
                  <div
                    key={c.id}
                    onPointerDown={(e) => onClipDown(e, c)}
                    onPointerMove={onClipMove}
                    onPointerUp={onClipUp}
                    title={`${label} — ${c.start.toFixed(2)}s → ${(c.start + c.duration).toFixed(2)}s`}
                    className={`absolute top-1 ${LANE_COLOR[lane]} border-2 border-foreground cursor-grab active:cursor-grabbing overflow-hidden ${selId === c.id ? "ring-2 ring-foreground" : ""}`}
                    style={{
                      left: c.start * pxPerSec,
                      width: Math.max(8, c.duration * pxPerSec),
                      height: LANE_H - 8,
                    }}
                  >
                    <span className="text-[10px] font-black uppercase px-1 truncate block">{label}</span>
                  </div>
                );
              })}
            </div>
          ))}

          {/* playhead */}
          <div className="absolute top-0 bottom-0 w-0.5 bg-brutal-pink pointer-events-none"
            style={{ left: playhead * pxPerSec }}>
            <div className="w-2 h-2 -ml-[3px] bg-brutal-pink" />
          </div>
        </div>
      </div>

      {sel && sel.kind === "text" && (
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <label className="font-black uppercase">Text</label>
          <input
            value={sel.text ?? ""}
            onChange={(e) => setClips(clips.map((c) => c.id === sel.id ? { ...c, text: e.target.value } : c))}
            className="brutal-input p-1 flex-1"
          />
          <label className="font-black uppercase">Dur</label>
          <input
            type="number" min={0.1} step={0.1} value={sel.duration.toFixed(1)}
            onChange={(e) => setClips(clips.map((c) => c.id === sel.id ? { ...c, duration: Math.max(0.1, +e.target.value) } : c))}
            className="brutal-input p-1 w-16"
          />
        </div>
      )}

      {sel && sel.kind === "audio" && (
        <div className="flex items-center gap-2 text-[11px] font-mono">
          <label className="font-black uppercase">Gain</label>
          <input
            type="range" min={0} max={3} step={0.05} value={sel.gain ?? 1}
            onChange={(e) => setClips(clips.map((c) => c.id === sel.id ? { ...c, gain: +e.target.value } : c))}
            className="flex-1"
          />
          <span className="font-black w-12 text-right">{(sel.gain ?? 1).toFixed(2)}×</span>
        </div>
      )}

      <p className="font-mono text-[10px] opacity-60">
        Tip: pick media → +V / +A / +T or ⚡ AUTO-CAP for caption skeleton. Drag blocks (snaps 0.25s).
        Click ruler to move playhead. SPLIT cuts the selected clip. RENDER concatenates V, mixes A1, and burns T1 overlays.
      </p>
    </div>
  );
}
