import { useState } from "react";
import { toast } from "sonner";
import type { MediaItem } from "@/lib/media";
import * as Ops from "@/lib/operations";
import { downloadBlob } from "@/lib/ffmpeg-client";
import { TimelineTrimmer } from "./TimelineTrimmer";
import { CropOverlay } from "./CropOverlay";

interface Props {
  selected: MediaItem | null;
  library: MediaItem[];
  onResult: (item: MediaItem) => void;
  busy: boolean;
  setBusy: (b: boolean) => void;
  setLog: (s: string) => void;
  setProgress: (n: number) => void;
  playhead: number;
  onOp?: (rec: { op: string; params?: Record<string, unknown> }) => void;
}

const TABS = [
  { id: "trim", label: "TRIM", color: "bg-brutal-yellow" },
  { id: "crop", label: "CROP", color: "bg-brutal-cyan" },
  { id: "rotate", label: "ROTATE", color: "bg-brutal-lime" },
  { id: "speed", label: "SPEED", color: "bg-brutal-pink" },
  { id: "text", label: "TEXT", color: "bg-brutal-orange" },
  { id: "subs", label: "SUBS", color: "bg-brutal-cyan" },
  { id: "image", label: "IMAGE", color: "bg-brutal-yellow" },
  { id: "concat", label: "JOIN", color: "bg-brutal-cyan" },
  { id: "trans", label: "FADE", color: "bg-brutal-pink" },
  { id: "pip", label: "OVERLAY", color: "bg-brutal-lime" },
  { id: "filter", label: "FX", color: "bg-brutal-pink" },
  { id: "grade", label: "GRADE", color: "bg-brutal-orange" },
  { id: "audio", label: "AUDIO", color: "bg-brutal-orange" },
  { id: "export", label: "EXPORT", color: "bg-brutal-yellow" },
] as const;


type TabId = typeof TABS[number]["id"];

export function OperationsPanel(props: Props) {
  const [tab, setTab] = useState<TabId>("trim");
  const { selected, busy, playhead } = props;

  const run = async (
    fn: () => Promise<MediaItem>,
    op?: string,
    params?: Record<string, unknown>,
  ) => {
    if (props.busy) return;
    props.setBusy(true);
    props.setProgress(0);
    props.setLog("Starting…");
    const toastId = toast.loading("Processing…");
    try {
      const item = await fn();
      props.onResult(item);
      props.onOp?.({ op: op ?? tab, params });
      props.setLog(`Done: ${item.name}`);
      props.setProgress(1);
      toast.success(item.name, { id: toastId });
    } catch (e) {
      const msg = (e as Error).message || "Failed";
      props.setLog(`Error: ${msg}`);
      toast.error(msg, { id: toastId });
    } finally {
      props.setBusy(false);
    }
  };

  const ctx = {
    onLog: (m: string) => props.setLog(m),
    onProgress: (r: number) => props.setProgress(r),
  };

  return (
    <div className="brutal-box bg-card p-4 flex flex-col gap-4">
      <h2 className="text-2xl font-black uppercase">Tools</h2>

      <div className="grid grid-cols-3 gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`brutal-btn py-2 text-xs ${tab === t.id ? t.color : "bg-card"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="brutal-box-sm bg-background p-3 min-h-[280px]">
        {!selected && tab !== "concat" && tab !== "pip" && tab !== "image" ? (
          <p className="font-mono text-xs text-muted-foreground text-center py-12">
            Select a media item first
          </p>
        ) : (
          <>
            {tab === "trim" && <TrimForm sel={selected!} run={run} ctx={ctx} busy={busy} playhead={playhead} />}
            {tab === "crop" && <CropForm sel={selected!} run={run} ctx={ctx} busy={busy} />}
            {tab === "rotate" && <RotateForm sel={selected!} run={run} ctx={ctx} busy={busy} />}
            {tab === "speed" && <SpeedForm sel={selected!} run={run} ctx={ctx} busy={busy} />}
            {tab === "text" && <TextForm sel={selected!} run={run} ctx={ctx} busy={busy} playhead={playhead} />}
            {tab === "subs" && <SubsForm sel={selected!} run={run} ctx={ctx} busy={busy} />}
            {tab === "image" && <ImageForm sel={selected} library={props.library} run={run} ctx={ctx} busy={busy} />}
            {tab === "concat" && <ConcatForm sel={selected} library={props.library} run={run} ctx={ctx} busy={busy} />}
            {tab === "trans" && <TransitionForm sel={selected} library={props.library} run={run} ctx={ctx} busy={busy} />}
            {tab === "pip" && <PiPForm sel={selected} library={props.library} run={run} ctx={ctx} busy={busy} />}
            {tab === "filter" && <FilterForm sel={selected!} run={run} ctx={ctx} busy={busy} />}
            {tab === "grade" && <GradeForm sel={selected!} run={run} ctx={ctx} busy={busy} />}
            {tab === "audio" && <AudioForm sel={selected!} library={props.library} run={run} ctx={ctx} busy={busy} />}
            {tab === "export" && <ExportForm sel={selected!} run={run} ctx={ctx} busy={busy} />}

          </>
        )}
      </div>
    </div>
  );
}

// ─── Form components ────────────────────────────────

type RunFn = (fn: () => Promise<MediaItem>, op?: string, params?: Record<string, unknown>) => void;
type Ctx = { onLog: (s: string) => void; onProgress: (n: number) => void };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-bold uppercase">
      {label}
      {children}
    </label>
  );
}

function GoButton({ onClick, busy, label = "RUN" }: { onClick: () => void; busy: boolean; label?: string }) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="brutal-btn bg-foreground text-background py-3 font-black uppercase mt-2"
    >
      {busy ? "PROCESSING..." : label}
    </button>
  );
}

function TrimForm({ sel, run, ctx, busy, playhead }: { sel: MediaItem; run: RunFn; ctx: Ctx; busy: boolean; playhead: number }) {
  const [s, setS] = useState(0);
  const [e, setE] = useState(sel.duration || 5);
  const dur = sel.duration || 0;
  return (
    <div className="flex flex-col gap-3">
      {dur > 0 ? (
        <TimelineTrimmer
          duration={dur}
          start={s}
          end={e}
          playhead={playhead}
          onChange={(ns, ne) => { setS(ns); setE(ne); }}
        />
      ) : (
        <p className="font-mono text-[10px] text-muted-foreground">No duration detected — use numeric inputs.</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Start (s)">
          <div className="flex gap-1">
            <input type="number" min={0} max={dur} step={0.01} value={s.toFixed(2)} onChange={(ev) => setS(+ev.target.value)} className="brutal-input p-2 flex-1 min-w-0" />
            <button type="button" onClick={() => setS(+playhead.toFixed(2))} className="brutal-btn bg-brutal-cyan px-2 text-[10px]" title="Use playhead">⌖</button>
          </div>
        </Field>
        <Field label="End (s)">
          <div className="flex gap-1">
            <input type="number" min={0} max={dur} step={0.01} value={e.toFixed(2)} onChange={(ev) => setE(+ev.target.value)} className="brutal-input p-2 flex-1 min-w-0" />
            <button type="button" onClick={() => setE(+playhead.toFixed(2))} className="brutal-btn bg-brutal-cyan px-2 text-[10px]" title="Use playhead">⌖</button>
          </div>
        </Field>
      </div>
      <GoButton busy={busy} onClick={() => run(() => Ops.opTrim(sel, s, e, ctx), "trim", { start: s, end: e })} label="CUT" />
    </div>
  );
}

function CropForm({ sel, run, ctx, busy }: { sel: MediaItem; run: RunFn; ctx: Ctx; busy: boolean }) {
  const srcW = sel.width || 640;
  const srcH = sel.height || 480;
  const [box, setBox] = useState({ x: 0, y: 0, w: srcW, h: srcH });

  const applyRatio = (r: number | null) => {
    if (r === null) { setBox({ x: 0, y: 0, w: srcW, h: srcH }); return; }
    let w = srcW, h = Math.round(srcW / r);
    if (h > srcH) { h = srcH; w = Math.round(srcH * r); }
    setBox({ x: Math.round((srcW - w) / 2), y: Math.round((srcH - h) / 2), w, h });
  };

  const ratios: { label: string; r: number | null }[] = [
    { label: "FREE", r: null },
    { label: "16:9", r: 16 / 9 },
    { label: "9:16", r: 9 / 16 },
    { label: "1:1", r: 1 },
    { label: "4:5", r: 4 / 5 },
    { label: "4:3", r: 4 / 3 },
  ];

  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-[10px] text-muted-foreground">
        Source: {srcW}×{srcH} → Output: {box.w}×{box.h}
      </p>
      <CropOverlay item={sel} value={box} onChange={setBox} />
      <div className="grid grid-cols-3 gap-1">
        {ratios.map((r) => (
          <button key={r.label} onClick={() => applyRatio(r.r)} className="brutal-btn bg-card py-1 text-[10px] font-black">{r.label}</button>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-1">
        <Field label="X"><input type="number" value={box.x} onChange={(e) => setBox({ ...box, x: +e.target.value })} className="brutal-input p-1 text-xs" /></Field>
        <Field label="Y"><input type="number" value={box.y} onChange={(e) => setBox({ ...box, y: +e.target.value })} className="brutal-input p-1 text-xs" /></Field>
        <Field label="W"><input type="number" value={box.w} onChange={(e) => setBox({ ...box, w: +e.target.value })} className="brutal-input p-1 text-xs" /></Field>
        <Field label="H"><input type="number" value={box.h} onChange={(e) => setBox({ ...box, h: +e.target.value })} className="brutal-input p-1 text-xs" /></Field>
      </div>
      <GoButton busy={busy} onClick={() => run(() => Ops.opCrop(sel, box.x, box.y, box.w, box.h, ctx), "crop", { x: box.x, y: box.y, w: box.w, h: box.h })} label="CROP" />
    </div>
  );
}

function RotateForm({ sel, run, ctx, busy }: { sel: MediaItem; run: RunFn; ctx: Ctx; busy: boolean }) {
  const modes = ["90", "180", "270", "hflip", "vflip"] as const;
  return (
    <div className="grid grid-cols-2 gap-2">
      {modes.map((m) => (
        <button key={m} disabled={busy}
          onClick={() => run(() => Ops.opRotate(sel, m, ctx), "rotate", { mode: m })}
          className="brutal-btn bg-brutal-lime p-3 uppercase font-black">
          {m === "hflip" ? "FLIP H" : m === "vflip" ? "FLIP V" : `${m}°`}
        </button>
      ))}
    </div>
  );
}

function SpeedForm({ sel, run, ctx, busy }: { sel: MediaItem; run: RunFn; ctx: Ctx; busy: boolean }) {
  const [f, setF] = useState(1.5);
  const presets = [0.25, 0.5, 1, 1.5, 2, 4];
  return (
    <div className="flex flex-col gap-3">
      <Field label={`Speed: ${f}×`}>
        <input type="range" min={0.25} max={4} step={0.05} value={f} onChange={(e) => setF(+e.target.value)} className="accent-foreground" />
      </Field>
      <div className="grid grid-cols-3 gap-1">
        {presets.map((p) => (
          <button key={p} onClick={() => setF(p)} className={`brutal-btn py-1 text-xs ${f === p ? "bg-brutal-pink" : "bg-card"}`}>{p}×</button>
        ))}
      </div>
      <GoButton busy={busy} onClick={() => run(() => Ops.opSpeed(sel, f, ctx), "speed", { factor: f })} label="APPLY SPEED" />
    </div>
  );
}

function TextForm({ sel, run, ctx, busy, playhead }: { sel: MediaItem; run: RunFn; ctx: Ctx; busy: boolean; playhead: number }) {
  const [text, setText] = useState("HELLO");
  const [size, setSize] = useState(64);
  const [color, setColor] = useState("yellow");
  const [pos, setPos] = useState<"top" | "center" | "bottom">("bottom");
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(sel.duration || 5);
  const xy: Record<string, [string, string]> = {
    top: ["(w-text_w)/2", "60"],
    center: ["(w-text_w)/2", "(h-text_h)/2"],
    bottom: ["(w-text_w)/2", "h-text_h-60"],
  };
  return (
    <div className="flex flex-col gap-3">
      <Field label="Text"><input value={text} onChange={(e) => setText(e.target.value)} className="brutal-input p-2" /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Size"><input type="number" value={size} onChange={(e) => setSize(+e.target.value)} className="brutal-input p-2" /></Field>
        <Field label="Color"><input value={color} onChange={(e) => setColor(e.target.value)} className="brutal-input p-2" placeholder="white / #ff0" /></Field>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {(["top", "center", "bottom"] as const).map((p) => (
          <button key={p} onClick={() => setPos(p)} className={`brutal-btn py-1 text-xs uppercase ${pos === p ? "bg-brutal-orange" : "bg-card"}`}>{p}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Start (s)">
          <div className="flex gap-1"><input type="number" step={0.1} value={start} onChange={(e) => setStart(+e.target.value)} className="brutal-input p-2 flex-1 min-w-0" /><button type="button" onClick={() => setStart(+playhead.toFixed(2))} className="brutal-btn bg-brutal-cyan px-2 text-[10px]">⌖</button></div>
        </Field>
        <Field label="End (s)">
          <div className="flex gap-1"><input type="number" step={0.1} value={end} onChange={(e) => setEnd(+e.target.value)} className="brutal-input p-2 flex-1 min-w-0" /><button type="button" onClick={() => setEnd(+playhead.toFixed(2))} className="brutal-btn bg-brutal-cyan px-2 text-[10px]">⌖</button></div>
        </Field>
      </div>
      <GoButton busy={busy} onClick={() => run(() => Ops.opText(sel, text, xy[pos][0], xy[pos][1], size, color, start, end, ctx), "text", { text, x: xy[pos][0], y: xy[pos][1], size, color, start, end })} label="ADD TEXT" />
    </div>
  );
}

function MediaPicker({ items, kind, value, onChange, label }: { items: MediaItem[]; kind: MediaItem["kind"]; value: string; onChange: (id: string) => void; label: string }) {
  const opts = items.filter((i) => i.kind === kind);
  return (
    <Field label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="brutal-input p-2">
        <option value="">— pick —</option>
        {opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </Field>
  );
}

function ImageForm({ sel, library, run, ctx, busy }: { sel: MediaItem | null; library: MediaItem[]; run: RunFn; ctx: Ctx; busy: boolean }) {
  const [imgId, setImgId] = useState("");
  const [x, setX] = useState(20);
  const [y, setY] = useState(20);
  const [scale, setScale] = useState(0.25);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(sel?.duration || 5);
  const img = library.find((i) => i.id === imgId);
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-[10px] text-muted-foreground">Base: {sel?.name ?? "—"}</p>
      <MediaPicker items={library} kind="image" value={imgId} onChange={setImgId} label="Overlay Image" />
      <div className="grid grid-cols-2 gap-2">
        <Field label="X"><input type="number" value={x} onChange={(e) => setX(+e.target.value)} className="brutal-input p-2" /></Field>
        <Field label="Y"><input type="number" value={y} onChange={(e) => setY(+e.target.value)} className="brutal-input p-2" /></Field>
        <Field label="Scale"><input type="number" step={0.05} value={scale} onChange={(e) => setScale(+e.target.value)} className="brutal-input p-2" /></Field>
        <Field label="Start"><input type="number" step={0.1} value={start} onChange={(e) => setStart(+e.target.value)} className="brutal-input p-2" /></Field>
      </div>
      <Field label="End"><input type="number" step={0.1} value={end} onChange={(e) => setEnd(+e.target.value)} className="brutal-input p-2" /></Field>
      <button disabled={busy || !sel || !img} onClick={() => sel && img && run(() => Ops.opImageOverlay(sel, img, x, y, scale, start, end, ctx))}
        className="brutal-btn bg-foreground text-background py-3 font-black uppercase mt-2">
        {busy ? "..." : "ADD IMAGE"}
      </button>
    </div>
  );
}

function ConcatForm({ sel, library, run, ctx, busy }: { sel: MediaItem | null; library: MediaItem[]; run: RunFn; ctx: Ctx; busy: boolean }) {
  const videos = library.filter((i) => i.kind === "video");
  const [ids, setIds] = useState<string[]>(sel?.kind === "video" ? [sel.id] : []);
  const clips = ids.map((id) => videos.find((v) => v.id === id)).filter(Boolean) as MediaItem[];
  const add = (id: string) => { if (id && !ids.includes(id)) setIds([...ids, id]); };
  const move = (idx: number, delta: number) => {
    const j = idx + delta;
    if (j < 0 || j >= ids.length) return;
    const next = [...ids];
    [next[idx], next[j]] = [next[j], next[idx]];
    setIds(next);
  };
  const remove = (idx: number) => setIds(ids.filter((_, i) => i !== idx));
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-[10px] text-muted-foreground">
        Join 2+ clips back-to-back. Normalized to 1280×720 / 30fps.
      </p>
      <Field label="Add clip to sequence">
        <select onChange={(e) => { add(e.target.value); e.target.value = ""; }} className="brutal-input p-2" defaultValue="">
          <option value="">— pick —</option>
          {videos.filter((v) => !ids.includes(v.id)).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </Field>
      <ol className="flex flex-col gap-1">
        {clips.map((c, i) => (
          <li key={c.id} className="brutal-box-sm bg-card p-2 flex items-center gap-2 text-xs font-mono">
            <span className="font-black w-5">{i + 1}.</span>
            <span className="flex-1 truncate">{c.name}</span>
            <button onClick={() => move(i, -1)} disabled={i === 0} className="brutal-btn bg-card px-1.5">↑</button>
            <button onClick={() => move(i, 1)} disabled={i === clips.length - 1} className="brutal-btn bg-card px-1.5">↓</button>
            <button onClick={() => remove(i)} className="brutal-btn bg-brutal-pink px-1.5">✕</button>
          </li>
        ))}
        {clips.length === 0 && <li className="font-mono text-[10px] text-muted-foreground text-center py-3">Empty sequence</li>}
      </ol>
      <button disabled={busy || clips.length < 2} onClick={() => run(() => Ops.opConcatMany(clips, ctx))}
        className="brutal-btn bg-foreground text-background py-3 font-black uppercase mt-2">
        {busy ? "..." : `JOIN ${clips.length} CLIPS`}
      </button>
    </div>
  );
}

function TransitionForm({ sel, library, run, ctx, busy }: { sel: MediaItem | null; library: MediaItem[]; run: RunFn; ctx: Ctx; busy: boolean }) {
  const [bId, setBId] = useState("");
  const [kind, setKind] = useState("fade");
  const [duration, setDuration] = useState(1);
  const b = library.find((i) => i.id === bId);
  const kinds = ["fade", "wipeleft", "wiperight", "wipeup", "wipedown", "slideleft", "slideright", "circleopen", "circleclose", "dissolve", "pixelize", "radial"];
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-[10px] text-muted-foreground">A: {sel?.name ?? "—"} → B</p>
      <MediaPicker items={library.filter((i) => i.id !== sel?.id)} kind="video" value={bId} onChange={setBId} label="Clip B" />
      <Field label="Transition">
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="brutal-input p-2">
          {kinds.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
      </Field>
      <Field label={`Duration: ${duration}s`}>
        <input type="range" min={0.2} max={3} step={0.1} value={duration} onChange={(e) => setDuration(+e.target.value)} className="accent-foreground" />
      </Field>
      <button disabled={busy || !sel || !b || sel.kind !== "video"} onClick={() => sel && b && run(() => Ops.opTransition(sel, b, kind, duration, ctx))}
        className="brutal-btn bg-foreground text-background py-3 font-black uppercase mt-2">
        {busy ? "..." : "CROSSFADE A → B"}
      </button>
    </div>
  );
}


function PiPForm({ sel, library, run, ctx, busy }: { sel: MediaItem | null; library: MediaItem[]; run: RunFn; ctx: Ctx; busy: boolean }) {
  const [bId, setBId] = useState("");
  const [x, setX] = useState(20);
  const [y, setY] = useState(20);
  const [scale, setScale] = useState(0.3);
  const b = library.find((i) => i.id === bId);
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-[10px] text-muted-foreground">Base: {sel?.name ?? "—"}</p>
      <MediaPicker items={library.filter((i) => i.id !== sel?.id)} kind="video" value={bId} onChange={setBId} label="Overlay video" />
      <div className="grid grid-cols-3 gap-2">
        <Field label="X"><input type="number" value={x} onChange={(e) => setX(+e.target.value)} className="brutal-input p-2" /></Field>
        <Field label="Y"><input type="number" value={y} onChange={(e) => setY(+e.target.value)} className="brutal-input p-2" /></Field>
        <Field label="Scale"><input type="number" step={0.05} value={scale} onChange={(e) => setScale(+e.target.value)} className="brutal-input p-2" /></Field>
      </div>
      <button disabled={busy || !sel || !b} onClick={() => sel && b && run(() => Ops.opPiP(sel, b, x, y, scale, ctx))}
        className="brutal-btn bg-foreground text-background py-3 font-black uppercase mt-2">
        {busy ? "..." : "OVERLAY VIDEOS"}
      </button>
    </div>
  );
}

function FilterForm({ sel, run, ctx, busy }: { sel: MediaItem; run: RunFn; ctx: Ctx; busy: boolean }) {
  const fxs = ["grayscale", "sepia", "invert", "blur", "vintage", "bright", "contrast"] as const;
  return (
    <div className="grid grid-cols-2 gap-2">
      {fxs.map((fx) => (
        <button key={fx} disabled={busy} onClick={() => run(() => Ops.opFilter(sel, fx, ctx), "filter", { fx })}
          className="brutal-btn bg-brutal-pink py-3 uppercase font-black text-xs">{fx}</button>
      ))}
    </div>
  );
}

function AudioForm({ sel, library, run, ctx, busy }: { sel: MediaItem; library: MediaItem[]; run: RunFn; ctx: Ctx; busy: boolean }) {
  const [gain, setGain] = useState(1.5);
  const [audioId, setAudioId] = useState("");
  const a = library.find((i) => i.id === audioId);
  return (
    <div className="flex flex-col gap-3">
      <Field label={`Volume: ${gain}×`}>
        <input type="range" min={0} max={4} step={0.1} value={gain} onChange={(e) => setGain(+e.target.value)} className="accent-foreground" />
      </Field>
      <button disabled={busy} onClick={() => run(() => Ops.opVolume(sel, gain, ctx), "volume", { gain })}
        className="brutal-btn bg-brutal-orange py-2 font-black uppercase text-xs">SET VOLUME</button>
      <button disabled={busy} onClick={() => run(() => Ops.opVolume(sel, 0, ctx), "volume", { gain: 0 })}
        className="brutal-btn bg-brutal-pink py-2 font-black uppercase text-xs">MUTE</button>
      <button disabled={busy} onClick={() => run(() => Ops.opExtractAudio(sel, ctx), "extractAudio")}
        className="brutal-btn bg-brutal-cyan py-2 font-black uppercase text-xs">EXTRACT AUDIO (MP3)</button>
      <MediaPicker items={library} kind="audio" value={audioId} onChange={setAudioId} label="Replace audio with…" />
      <button disabled={busy || !a} onClick={() => a && run(() => Ops.opReplaceAudio(sel, a, ctx))}
        className="brutal-btn bg-brutal-lime py-2 font-black uppercase text-xs">REPLACE AUDIO</button>
    </div>
  );
}

function GradeForm({ sel, run, ctx, busy }: { sel: MediaItem; run: RunFn; ctx: Ctx; busy: boolean }) {
  const [b, setB] = useState(0);
  const [c, setC] = useState(1);
  const [s, setS] = useState(1);
  const [g, setG] = useState(1);
  const reset = () => { setB(0); setC(1); setS(1); setG(1); };
  const presets: { name: string; v: { b: number; c: number; s: number; g: number } }[] = [
    { name: "NEUTRAL", v: { b: 0, c: 1, s: 1, g: 1 } },
    { name: "PUNCHY", v: { b: 0.05, c: 1.2, s: 1.3, g: 1 } },
    { name: "WARM", v: { b: 0.05, c: 1.05, s: 1.1, g: 0.95 } },
    { name: "COOL", v: { b: -0.02, c: 1.1, s: 0.9, g: 1.05 } },
    { name: "FADED", v: { b: 0.05, c: 0.85, s: 0.8, g: 1.15 } },
    { name: "NOIR", v: { b: -0.05, c: 1.4, s: 0, g: 1 } },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-1">
        {presets.map((p) => (
          <button key={p.name} onClick={() => { setB(p.v.b); setC(p.v.c); setS(p.v.s); setG(p.v.g); }}
            className="brutal-btn bg-card py-1 text-[10px] font-black">{p.name}</button>
        ))}
      </div>
      <Field label={`Brightness: ${b.toFixed(2)}`}>
        <input type="range" min={-1} max={1} step={0.01} value={b} onChange={(e) => setB(+e.target.value)} className="accent-foreground" />
      </Field>
      <Field label={`Contrast: ${c.toFixed(2)}`}>
        <input type="range" min={0} max={2} step={0.01} value={c} onChange={(e) => setC(+e.target.value)} className="accent-foreground" />
      </Field>
      <Field label={`Saturation: ${s.toFixed(2)}`}>
        <input type="range" min={0} max={3} step={0.01} value={s} onChange={(e) => setS(+e.target.value)} className="accent-foreground" />
      </Field>
      <Field label={`Gamma: ${g.toFixed(2)}`}>
        <input type="range" min={0.3} max={3} step={0.01} value={g} onChange={(e) => setG(+e.target.value)} className="accent-foreground" />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={reset} className="brutal-btn bg-card py-2 font-black uppercase text-xs">RESET</button>
        <GoButton busy={busy} onClick={() => run(() => Ops.opColorGrade(sel, { brightness: b, contrast: c, saturation: s, gamma: g }, ctx), "grade", { opts: { brightness: b, contrast: c, saturation: s, gamma: g } })} label="GRADE" />
      </div>
    </div>
  );
}

type ExportFmt = "mp4" | "webm" | "mov" | "mkv" | "gif" | "mp3" | "wav";

function ExportForm({ sel, run, ctx, busy }: { sel: MediaItem; run: RunFn; ctx: Ctx; busy: boolean }) {
  const [resolution, setResolution] = useState<Ops.ExportOptions["resolution"]>("source");
  const [quality, setQuality] = useState<Ops.ExportOptions["quality"]>("medium");
  const [fps, setFps] = useState<number>(0);

  const exportAndDownload = (fmt: ExportFmt) => {
    const opts = { resolution, quality, fps: fps || undefined };
    run(async () => {
      const out = await Ops.opExport(sel, fmt, ctx, opts);
      downloadBlob(out.blob, out.name);
      return out;
    }, "export", { fmt, opts });
  };

  const applyPreset = (p: { res: Ops.ExportOptions["resolution"]; q: Ops.ExportOptions["quality"]; fps: number; fmt: ExportFmt; label: string }) => {
    setResolution(p.res); setQuality(p.q); setFps(p.fps);
    setTimeout(() => exportAndDownload(p.fmt), 0);
  };

  const socialPresets = [
    { label: "YT 1080P", res: "1080" as const, q: "high" as const, fps: 30, fmt: "mp4" as const },
    { label: "YT 4K", res: "2160" as const, q: "high" as const, fps: 30, fmt: "mp4" as const },
    { label: "IG REEL", res: "1080" as const, q: "medium" as const, fps: 30, fmt: "mp4" as const },
    { label: "TWEET", res: "720" as const, q: "medium" as const, fps: 30, fmt: "mp4" as const },
    { label: "WEB GIF", res: "480" as const, q: "medium" as const, fps: 15, fmt: "gif" as const },
    { label: "PODCAST", res: "source" as const, q: "high" as const, fps: 0, fmt: "mp3" as const },
  ];

  const formats: ExportFmt[] = ["mp4", "webm", "mov", "mkv", "gif", "mp3", "wav"];

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-1">
        {socialPresets.map((p) => (
          <button key={p.label} disabled={busy} onClick={() => applyPreset(p)}
            className="brutal-btn bg-brutal-cyan py-1 text-[10px] font-black">{p.label}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Resolution">
          <select value={resolution} onChange={(e) => setResolution(e.target.value as Ops.ExportOptions["resolution"])} className="brutal-input p-2">
            <option value="source">Source</option>
            <option value="2160">2160p (4K)</option>
            <option value="1440">1440p</option>
            <option value="1080">1080p</option>
            <option value="720">720p</option>
            <option value="480">480p</option>
            <option value="360">360p</option>
          </select>
        </Field>
        <Field label="Quality">
          <select value={quality} onChange={(e) => setQuality(e.target.value as Ops.ExportOptions["quality"])} className="brutal-input p-2">
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </Field>
      </div>
      <Field label="FPS (0 = source)">
        <input type="number" min={0} max={120} value={fps} onChange={(e) => setFps(+e.target.value)} className="brutal-input p-2" />
      </Field>
      <p className="font-mono text-[10px] text-muted-foreground">Pick a format to encode + download:</p>
      <div className="grid grid-cols-2 gap-2">
        {formats.map((f) => (
          <button key={f} disabled={busy} onClick={() => exportAndDownload(f)}
            className="brutal-btn bg-brutal-yellow py-3 font-black uppercase">{f}</button>
        ))}
      </div>
      <button disabled={busy} onClick={() => downloadBlob(sel.blob, sel.name)}
        className="brutal-btn bg-foreground text-background py-2 font-black uppercase text-xs mt-2">
        DOWNLOAD AS-IS
      </button>
    </div>
  );
}


function SubsForm({ sel, run, ctx, busy }: { sel: MediaItem; run: RunFn; ctx: Ctx; busy: boolean }) {
  const sample = `1\n00:00:00,500 --> 00:00:03,000\nHello from CHOPSHOP\n\n2\n00:00:03,500 --> 00:00:06,000\nBurn-in subtitles right in your browser`;
  const [srt, setSrt] = useState(sample);
  const [size, setSize] = useState(28);
  const [color, setColor] = useState("yellow");
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setSrt(await f.text());
  };
  return (
    <div className="flex flex-col gap-3">
      <label className="brutal-btn bg-brutal-cyan py-2 text-xs font-black uppercase text-center cursor-pointer">
        UPLOAD .SRT / .VTT
        <input type="file" accept=".srt,.vtt,text/plain" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      <Field label="SRT content">
        <textarea value={srt} onChange={(e) => setSrt(e.target.value)} rows={8}
          className="brutal-input p-2 font-mono text-[10px] resize-y" />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Font size"><input type="number" value={size} onChange={(e) => setSize(+e.target.value)} className="brutal-input p-2" /></Field>
        <Field label="Color"><input value={color} onChange={(e) => setColor(e.target.value)} className="brutal-input p-2" placeholder="white / yellow / red" /></Field>
      </div>
      <GoButton busy={busy} onClick={() => run(() => Ops.opSubtitles(sel, srt, size, color, ctx), "subs", { srt, size, color })} label="BURN SUBS" />
    </div>
  );
}
