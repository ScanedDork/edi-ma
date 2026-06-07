import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { MediaItem } from "@/lib/media";
import { UploadZone } from "@/components/editor/UploadZone";
import { MediaLibrary } from "@/components/editor/MediaLibrary";
import { Preview } from "@/components/editor/Preview";
import { OperationsPanel } from "@/components/editor/OperationsPanel";
import { loadLibrary, saveLibrary, clearLibrary } from "@/lib/persistence";
import { runStep, REPLAYABLE_OPS, type RecipeStep } from "@/lib/recipe";
import { getFFmpeg, cancelFFmpeg, isLoaded, isMultithreaded, onStatus, type FFStatus } from "@/lib/ffmpeg-client";
import { Timeline, type TimelineClip } from "@/components/editor/Timeline";
import { StorageSettings } from "@/components/editor/StorageSettings";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Edi ma — Open-Source Browser Video Editor" },
      { name: "description", content: "Open-source, account-free video editor. Cut, crop, caption, mix and export entirely in your browser — or self-host the storage backend." },
      { property: "og:title", content: "Edi ma" },
      { property: "og:description", content: "Open-source, fully local browser video editor by Ramar Ranjeet Skanda." },
      { property: "og:url", content: "/" },
    ],
    links: [{ rel: "canonical", href: "/" }],
  }),
  component: EditorPage,
});

function EditorPage() {
  const [library, setLibrary] = useState<MediaItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState("Ready. Drop a video to begin. (Press SPACE to play/pause, ? for shortcuts)");
  const [progress, setProgress] = useState(0);
  const [playhead, setPlayhead] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showStorage, setShowStorage] = useState(false);
  const history = useRef<string[]>([]);
  const [recipe, setRecipe] = useState<RecipeStep[]>([]);
  const saveTimer = useRef<number | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const [ffStatus, setFfStatus] = useState<FFStatus>("idle");
  const [timelineClips, setTimelineClips] = useState<TimelineClip[]>([]);
  const [showTimeline, setShowTimeline] = useState(false);

  // Subscribe to ffmpeg engine status (also syncs initial state on client only)
  useEffect(() => onStatus(setFfStatus), []);

  // Persist timeline across sessions
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem("chopshop.timeline");
      if (raw) setTimelineClips(JSON.parse(raw));
    } catch { /* noop */ }
  }, []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    try { window.localStorage.setItem("chopshop.timeline", JSON.stringify(timelineClips)); } catch { /* noop */ }
  }, [timelineClips]);

  // Register service worker (PWA cache for ffmpeg core + offline shell)
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;
    if (window.location.hostname === "localhost") return; // avoid dev caching surprises
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch(() => { /* noop */ });
  }, []);

  const handleLoadFFmpeg = useCallback(async () => {
    if (isLoaded()) { toast.success("FFmpeg already loaded"); return; }
    const id = toast.loading("Loading FFmpeg core (~31MB)…");
    setProgress(0);
    try {
      await getFFmpeg((m) => setLog(m), (p) => setProgress(p));
      toast.success("FFmpeg ready", { id });
      setProgress(1);
    } catch (e) {
      toast.error((e as Error).message || "Load failed", { id });
    }
  }, []);

  const handleStop = useCallback(() => {
    const ok = cancelFFmpeg();
    if (ok) {
      toast.message("Stopped — engine reset");
      setBusy(false);
      setProgress(0);
      setLog("Stopped. Engine will reload on next operation.");
    } else {
      toast.message("Nothing to stop");
    }
  }, []);


  const selected = library.find((m) => m.id === selectedId) ?? null;

  // Hydrate from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const items = await loadLibrary();
      if (cancelled) return;
      if (items.length) {
        setLibrary(items);
        setSelectedId(items[0].id);
        toast.success(`Restored ${items.length} item${items.length === 1 ? "" : "s"} from last session`);
      }
      setHydrated(true);
    })();
    return () => { cancelled = true; };
  }, []);

  // Debounced autosave
  useEffect(() => {
    if (!hydrated) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { void saveLibrary(library); }, 800);
    return () => { if (saveTimer.current) window.clearTimeout(saveTimer.current); };
  }, [library, hydrated]);

  const handleAdd = useCallback((items: MediaItem[]) => {
    setLibrary((prev) => [...prev, ...items]);
    if (items[0]) setSelectedId(items[0].id);
  }, []);

  const handleResult = useCallback((item: MediaItem) => {
    setLibrary((prev) => {
      // Track previously selected id for undo
      setSelectedId((curId) => {
        if (curId) history.current = [...history.current, curId].slice(-20);
        return item.id;
      });
      return [...prev, item];
    });
  }, []);

  const handleUndo = useCallback(() => {
    const prev = history.current.pop();
    if (!prev) { toast.message("Nothing to undo"); return; }
    setSelectedId(prev);
    toast.success("Reverted to previous version");
  }, []);

  const handleOp = useCallback((rec: { op: string; params?: Record<string, unknown> }) => {
    // Wait a tick so library has the newly added item
    setTimeout(() => {
      setLibrary((lib) => {
        const last = lib[lib.length - 1];
        setRecipe((r) => [...r, {
          at: new Date().toISOString(),
          op: rec.op,
          params: rec.params,
          produced: last?.name ?? "?",
        }]);
        return lib;
      });
    }, 0);
  }, []);

  const handleReplayStep = useCallback(async (step: RecipeStep) => {
    if (!selected) { toast.error("Select a source clip first"); return; }
    if (!REPLAYABLE_OPS.has(step.op)) { toast.error(`Cannot replay "${step.op}" (multi-source)`); return; }
    setBusy(true); setProgress(0); setLog(`Replaying ${step.op}…`);
    const toastId = toast.loading(`Replaying ${step.op}…`);
    try {
      const out = await runStep(step, selected, {
        onLog: (m) => setLog(m),
        onProgress: (p) => setProgress(p),
      });
      handleResult(out);
      toast.success(`Replayed: ${out.name}`, { id: toastId });
      setProgress(1);
    } catch (e) {
      const msg = (e as Error).message || "Failed";
      setLog(`Error: ${msg}`);
      toast.error(msg, { id: toastId });
    } finally {
      setBusy(false);
    }
  }, [selected, handleResult]);

  const handleReplayAll = useCallback(async () => {
    if (!selected) { toast.error("Select a source clip first"); return; }
    const playable = recipe.filter((s) => REPLAYABLE_OPS.has(s.op));
    if (playable.length === 0) { toast.error("No replayable steps"); return; }
    setBusy(true);
    let cur = selected;
    try {
      for (let i = 0; i < playable.length; i++) {
        const step = playable[i];
        setLog(`Replay ${i + 1}/${playable.length}: ${step.op}`);
        cur = await runStep(step, cur, {
          onLog: (m) => setLog(`[${i + 1}/${playable.length}] ${m}`),
          onProgress: (p) => setProgress((i + p) / playable.length),
        });
        handleResult(cur);
      }
      toast.success(`Replayed ${playable.length} step${playable.length === 1 ? "" : "s"}`);
      setProgress(1);
    } catch (e) {
      toast.error((e as Error).message || "Replay failed");
    } finally {
      setBusy(false);
    }
  }, [selected, recipe, handleResult]);

  const handleExportRecipe = useCallback(() => {
    const data = {
      app: "CHOPSHOP",
      version: 1,
      exportedAt: new Date().toISOString(),
      steps: recipe,
      mediaSnapshot: library.map((m) => ({ id: m.id, name: m.name, kind: m.kind, duration: m.duration, width: m.width, height: m.height })),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `chopshop-recipe-${Date.now()}.chop.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast.success(`Exported ${recipe.length} step${recipe.length === 1 ? "" : "s"}`);
  }, [recipe, library]);

  const handleImportRecipe = useCallback((file: File) => {
    const r = new FileReader();
    r.onload = () => {
      try {
        const data = JSON.parse(String(r.result));
        if (!Array.isArray(data?.steps)) throw new Error("Invalid recipe");
        setRecipe(data.steps);
        toast.success(`Loaded ${data.steps.length} step${data.steps.length === 1 ? "" : "s"} — select a clip and press ▶ REPLAY`);
      } catch (e) {
        toast.error("Invalid recipe file: " + (e as Error).message);
      }
    };
    r.readAsText(file);
  }, []);

  const handleRemove = useCallback((id: string) => {
    setLibrary((prev) => {
      const m = prev.find((x) => x.id === id);
      if (m) URL.revokeObjectURL(m.url);
      return prev.filter((x) => x.id !== id);
    });
    setSelectedId((cur) => (cur === id ? null : cur));
  }, []);

  const handleClearAll = useCallback(async () => {
    if (!window.confirm("Clear all media and history? This cannot be undone.")) return;
    library.forEach((m) => URL.revokeObjectURL(m.url));
    setLibrary([]);
    setSelectedId(null);
    await clearLibrary();
    toast.success("Session cleared");
  }, [library]);

  useEffect(() => () => library.forEach((m) => URL.revokeObjectURL(m.url)), []); // eslint-disable-line

  // Keyboard shortcuts: ?=help, u=undo, n/p=next/prev clip
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "?" || (e.shiftKey && e.key === "/")) { e.preventDefault(); setShowHelp((s) => !s); }
      else if (e.key === "Escape") setShowHelp(false);
      else if ((e.key === "u" || e.key === "U") && !e.ctrlKey && !e.metaKey) { e.preventDefault(); handleUndo(); }
      else if (e.key === "n" || e.key === "p") {
        if (library.length < 2) return;
        const idx = library.findIndex((m) => m.id === selectedId);
        const next = e.key === "n" ? (idx + 1) % library.length : (idx - 1 + library.length) % library.length;
        setSelectedId(library[next].id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [library, selectedId, handleUndo]);

  const hasMedia = library.length > 0;


  return (
    <div className="min-h-screen">
      <header className="border-b-4 border-foreground bg-brutal-yellow">
        <div className="max-w-[1600px] mx-auto px-6 py-4 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-foreground text-background flex items-center justify-center font-black text-2xl border-2 border-foreground rotate-[-4deg]">
              ◤
            </div>
            <div>
              <h1 className="text-3xl font-black uppercase tracking-tight leading-none">Edi ma</h1>
              <p className="font-mono text-[10px] uppercase">Open-Source Browser Editor · v1.0</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="brutal-box-sm bg-card px-3 py-1">100% LOCAL</span>
            <span className="brutal-box-sm bg-brutal-lime px-3 py-1">NO ACCOUNT</span>
            <span className="brutal-box-sm bg-brutal-pink px-3 py-1">OPEN SOURCE</span>
            <span
              className={`brutal-box-sm px-3 py-1 ${ffStatus === "ready" ? "bg-brutal-lime" : ffStatus === "loading" ? "bg-brutal-yellow animate-pulse" : ffStatus === "error" ? "bg-brutal-pink" : "bg-card"}`}
              title={`FFmpeg engine — ${isMultithreaded() ? "multithreaded (SAB)" : "single-thread"}`}
            >
              FFMPEG: {ffStatus.toUpperCase()} {isMultithreaded() ? "·MT" : ""}
            </span>
            <button onClick={() => setShowStorage(true)} className="brutal-btn bg-card px-3 py-1 uppercase font-black" title="Storage backend: memory / local / server">⚙ STORAGE</button>
            <button onClick={() => setShowHelp(true)} className="brutal-btn bg-card px-3 py-1 uppercase font-black" title="Keyboard shortcuts (?)">?</button>
            {hasMedia && (
              <>
                <button onClick={handleUndo} disabled={busy} className="brutal-btn bg-brutal-yellow px-3 py-1 uppercase font-black" title="Revert to previous version (U)">
                  ↶ UNDO
                </button>
                <button onClick={handleExportRecipe} disabled={recipe.length === 0} className="brutal-btn bg-brutal-cyan px-3 py-1 uppercase font-black" title="Export edit recipe as .chop.json">
                  ⬇ RECIPE ({recipe.length})
                </button>
                <button onClick={() => importRef.current?.click()} className="brutal-btn bg-brutal-lime px-3 py-1 uppercase font-black" title="Import a .chop.json recipe">
                  ⬆ LOAD
                </button>
                <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportRecipe(f); e.target.value = ""; }} />
                <button onClick={handleClearAll} className="brutal-btn bg-card px-3 py-1 uppercase font-black">
                  CLEAR
                </button>
              </>
            )}
          </div>

        </div>
      </header>

      <main className="max-w-[1600px] mx-auto px-6 py-6">
        {!hasMedia ? (
          <div className="grid lg:grid-cols-[1fr_1fr] gap-6 items-start">
            <div>
              <h2 className="text-5xl md:text-6xl font-black uppercase leading-[0.95] mb-4">
                Cut. Caption.<br />Combine.<br />Conquer.
              </h2>
              <p className="font-mono text-sm leading-relaxed mb-6">
                The whole post-production studio in a browser tab. Trim, crop,
                rotate, change speed, add text overlays, drop images, join clips,
                picture-in-picture, color grade, filters, audio mixdown,
                auto-caption skeleton, export to MP4 / WEBM / MOV / GIF / MP3.
                Your files never leave this device.
              </p>
              <ul className="grid grid-cols-2 gap-2 text-xs font-mono mb-6">
                {["CUT", "CROP", "ROTATE", "SPEED", "TEXT", "IMAGE", "JOIN", "OVERLAY", "FILTERS", "GRADE", "MIX", "CAPTIONS", "TIMELINE", "EXPORT"].map((t) => (
                  <li key={t} className="brutal-box-sm bg-card p-2 font-black">→ {t}</li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col gap-3">
              <button
                onClick={handleLoadFFmpeg}
                disabled={ffStatus === "loading" || ffStatus === "ready"}
                title="Pre-warm the FFmpeg engine before uploading"
                className={`brutal-btn px-4 py-3 text-sm w-full font-black uppercase ${ffStatus === "ready" ? "bg-brutal-lime" : ffStatus === "loading" ? "bg-brutal-yellow animate-pulse" : "bg-brutal-cyan"}`}
              >
                {ffStatus === "ready" ? "✓ FFMPEG LOADED" : ffStatus === "loading" ? `LOADING… ${Math.round(progress * 100)}%` : "⚙ LOAD FFMPEG (31MB, one-time)"}
              </button>
              <UploadZone onAdd={handleAdd} />
            </div>
          </div>
        ) : (
          <div className="grid lg:grid-cols-[260px_1fr_360px] gap-4">
            <aside className="flex flex-col gap-3">
              <button
                onClick={handleLoadFFmpeg}
                disabled={ffStatus === "loading" || ffStatus === "ready"}
                title="Pre-warm the FFmpeg engine so the first edit starts instantly"
                className={`brutal-btn px-4 py-2 text-sm w-full font-black uppercase ${ffStatus === "ready" ? "bg-brutal-lime" : ffStatus === "loading" ? "bg-brutal-yellow animate-pulse" : "bg-brutal-cyan"}`}
              >
                {ffStatus === "ready" ? "✓ FFMPEG LOADED" : ffStatus === "loading" ? "LOADING…" : "⚙ LOAD FFMPEG"}
              </button>
              <UploadZone onAdd={handleAdd} compact />
              <div className="brutal-box bg-card p-3">
                <h3 className="font-black uppercase text-sm mb-2">Library</h3>
                <MediaLibrary
                  items={library}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onRemove={handleRemove}
                />
              </div>
            </aside>

            <section className="flex flex-col gap-3 min-w-0">
              <Preview item={selected} onTimeChange={setPlayhead} />
              <div className="brutal-box-sm bg-foreground text-background p-3 font-mono text-xs">
                <div className="flex items-center gap-3 mb-1">
                  <span className={`w-2 h-2 ${busy ? "bg-brutal-pink animate-pulse" : "bg-brutal-lime"}`} />
                  <span className="font-bold uppercase">{busy ? "PROCESSING" : "IDLE"}</span>
                  <span className="ml-auto">{Math.round(progress * 100)}%</span>
                  <button
                    onClick={handleStop}
                    disabled={!busy && !isLoaded()}
                    title="Stop current operation and reset the engine"
                    className="brutal-btn bg-brutal-pink text-foreground px-2 py-0.5 text-[10px] font-black uppercase disabled:opacity-40"
                  >
                    ■ STOP
                  </button>
                </div>
                <div className="h-2 bg-background/20 mb-2 overflow-hidden">
                  <div className="h-full bg-brutal-yellow transition-all" style={{ width: `${progress * 100}%` }} />
                </div>
                <div className="truncate opacity-70">{log}</div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowTimeline((s) => !s)}
                  className={`brutal-btn px-3 py-1 text-[11px] font-black uppercase ${showTimeline ? "bg-brutal-yellow" : "bg-card"}`}
                  title="Toggle multi-track timeline"
                >
                  {showTimeline ? "▼ HIDE TIMELINE" : "▶ SHOW TIMELINE"}
                </button>
                {showTimeline && (
                  <span className="font-mono text-[10px] opacity-60">{timelineClips.length} clip{timelineClips.length === 1 ? "" : "s"}</span>
                )}
              </div>
              {showTimeline && (
                <Timeline
                  library={library}
                  selected={selected}
                  clips={timelineClips}
                  setClips={setTimelineClips}
                  busy={busy}
                  onRender={handleResult}
                  setBusy={setBusy}
                  setLog={setLog}
                  setProgress={setProgress}
                />
              )}
            </section>

            <aside>
              <OperationsPanel
                selected={selected}
                library={library}
                onResult={handleResult}
                busy={busy}
                setBusy={setBusy}
                setLog={setLog}
                setProgress={setProgress}
                playhead={playhead}
                onOp={handleOp}
              />
              {recipe.length > 0 && (
                <div className="brutal-box bg-card p-3 mt-4">
                  <div className="flex items-center justify-between mb-2 gap-2">
                    <h3 className="font-black uppercase text-sm">Recipe ({recipe.length})</h3>
                    <button
                      onClick={handleReplayAll}
                      disabled={busy || !selected}
                      title={selected ? `Replay all replayable steps on ${selected.name}` : "Select a clip first"}
                      className="brutal-btn bg-brutal-lime px-2 py-1 text-[10px] font-black uppercase"
                    >
                      ▶ REPLAY ALL
                    </button>
                  </div>
                  <ol className="flex flex-col gap-1 max-h-56 overflow-auto font-mono text-[10px]">
                    {recipe.map((s, i) => {
                      const canReplay = REPLAYABLE_OPS.has(s.op);
                      return (
                        <li key={i} className="brutal-box-sm bg-background p-1.5 flex items-center gap-2">
                          <span className="font-black w-4">{i + 1}.</span>
                          <span className="uppercase font-bold">{s.op}</span>
                          <span className="truncate opacity-60 flex-1">{s.produced}</span>
                          <button
                            onClick={() => handleReplayStep(s)}
                            disabled={busy || !selected || !canReplay}
                            title={canReplay ? `Replay on selected clip` : `${s.op} requires multiple sources — not replayable`}
                            className={`brutal-btn px-1.5 py-0.5 text-[10px] font-black ${canReplay ? "bg-brutal-cyan" : "bg-card opacity-40"}`}
                          >
                            ▶
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                  <button onClick={() => setRecipe([])} className="brutal-btn bg-brutal-pink py-1 mt-2 text-[10px] w-full uppercase font-black">Clear recipe</button>
                </div>
              )}
            </aside>
          </div>
        )}
      </main>

      <footer className="border-t-4 border-foreground bg-card mt-12">
        <div className="max-w-[1600px] mx-auto px-6 py-4 flex items-center justify-between flex-wrap gap-2 font-mono text-[11px] uppercase">
          <span>Powered by ffmpeg.wasm — all processing in your browser</span>
          <span className="flex items-center gap-3">
            <span>Edi ma · © {new Date().getFullYear()} · MIT</span>
            <span>·</span>
            <span>By Ramar Ranjeet Skanda</span>
            <a href="https://github.com/ScanedDork" target="_blank" rel="noopener noreferrer" className="underline hover:bg-brutal-yellow px-1">GitHub</a>
            <a href="https://ranjeetskanda.com" target="_blank" rel="noopener noreferrer" className="underline hover:bg-brutal-yellow px-1">Portfolio</a>
          </span>
        </div>
      </footer>

      <StorageSettings open={showStorage} onClose={() => setShowStorage(false)} />


      {showHelp && (
        <div className="fixed inset-0 z-50 bg-foreground/70 flex items-center justify-center p-4" onClick={() => setShowHelp(false)}>
          <div className="brutal-box bg-card p-6 max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-black uppercase">Shortcuts</h2>
              <button onClick={() => setShowHelp(false)} className="brutal-btn bg-brutal-pink px-3 py-1 font-black">✕</button>
            </div>
            <ul className="font-mono text-sm flex flex-col gap-2">
              {[
                ["SPACE", "Play / pause preview"],
                ["U", "Undo (revert to previous version)"],
                ["N / P", "Next / previous clip in library"],
                ["?", "Toggle this help"],
                ["ESC", "Close dialogs"],
              ].map(([k, v]) => (
                <li key={k} className="flex items-center gap-3">
                  <span className="brutal-box-sm bg-brutal-yellow px-2 py-0.5 font-black min-w-[64px] text-center">{k}</span>
                  <span>{v}</span>
                </li>
              ))}
            </ul>
            <p className="font-mono text-[10px] mt-4 text-muted-foreground">
              All processing runs locally via ffmpeg.wasm — your files never leave the browser.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
