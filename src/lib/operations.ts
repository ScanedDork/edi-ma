import { getFFmpeg, setActiveHandlers, fetchFile, readOutput, ffTime, type ProgressHandler, type LogHandler } from "./ffmpeg-client";
import { createMediaItem, type MediaItem } from "./media";

export interface OpContext {
  onLog?: LogHandler;
  onProgress?: ProgressHandler;
}

async function prepare(ctx: OpContext) {
  // Replace handlers (no accumulation) before loading/using ffmpeg.
  setActiveHandlers(ctx.onLog ?? null, ctx.onProgress ?? null);
  const ff = await getFFmpeg(ctx.onLog, ctx.onProgress);
  // Reset progress to 0 at the start of an operation (after load may have set it to 1).
  ctx.onProgress?.(0);
  return ff;
}

function extOf(name: string, fallback = "mp4") {
  const m = name.match(/\.([a-z0-9]+)$/i);
  return (m ? m[1] : fallback).toLowerCase();
}

function mimeFor(ext: string): string {
  const map: Record<string, string> = {
    mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska",
    gif: "image/gif", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
    mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4",
  };
  return map[ext] ?? "application/octet-stream";
}

async function runAndCollect(
  ff: Awaited<ReturnType<typeof getFFmpeg>>,
  inputs: { name: string; data: Blob }[],
  args: string[],
  outName: string,
  outDisplayName: string
): Promise<MediaItem> {
  for (const i of inputs) await ff.writeFile(i.name, await fetchFile(i.data));
  await ff.exec(args);
  const ext = extOf(outName);
  const blob = await readOutput(ff, outName, mimeFor(ext));
  // cleanup
  for (const i of inputs) {
    try { await ff.deleteFile(i.name); } catch { /* noop */ }
  }
  try { await ff.deleteFile(outName); } catch { /* noop */ }
  return await createMediaItem(blob, outDisplayName);
}

// ─── OPERATIONS ────────────────────────────────────────────────

export async function opTrim(
  src: MediaItem, start: number, end: number, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inExt = extOf(src.name, "mp4");
  const inName = `in.${inExt}`;
  const outName = `trim.mp4`;
  const args = [
    "-ss", ffTime(start), "-to", ffTime(end), "-i", inName,
    "-map", "0:v:0", "-map", "0:a?",
    "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", outName,
  ];
  return runAndCollect(ff, [{ name: inName, data: src.blob }], args, outName, `trim-${src.name}`);
}

export async function opCrop(
  src: MediaItem, x: number, y: number, w: number, h: number, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  const outName = "crop.mp4";
  const args = [
    "-i", inName, "-vf", `crop=${w}:${h}:${x}:${y}`,
    "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "copy", outName,
  ];
  return runAndCollect(ff, [{ name: inName, data: src.blob }], args, outName, `crop-${src.name}`);
}

export async function opRotate(
  src: MediaItem, mode: "90" | "180" | "270" | "hflip" | "vflip", ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  const outName = "rot.mp4";
  const vf =
    mode === "90" ? "transpose=1" :
    mode === "270" ? "transpose=2" :
    mode === "180" ? "transpose=1,transpose=1" :
    mode === "hflip" ? "hflip" : "vflip";
  return runAndCollect(ff, [{ name: inName, data: src.blob }],
    ["-i", inName, "-vf", vf, "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "copy", outName],
    outName, `rot-${src.name}`);
}

export async function opSpeed(
  src: MediaItem, factor: number, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  const outName = "speed.mp4";
  // atempo only supports 0.5–2.0, chain if needed
  const buildAtempo = (f: number): string => {
    const parts: string[] = [];
    let r = f;
    while (r > 2.0) { parts.push("atempo=2.0"); r /= 2.0; }
    while (r < 0.5) { parts.push("atempo=0.5"); r /= 0.5; }
    parts.push(`atempo=${r.toFixed(4)}`);
    return parts.join(",");
  };
  const setpts = `setpts=${(1 / factor).toFixed(4)}*PTS`;
  const args = [
    "-i", inName,
    "-filter_complex", `[0:v]${setpts}[v];[0:a]${buildAtempo(factor)}[a]`,
    "-map", "[v]", "-map", "[a]",
    "-c:v", "libx264", "-preset", "ultrafast", outName,
  ];
  return runAndCollect(ff, [{ name: inName, data: src.blob }], args, outName, `${factor}x-${src.name}`);
}

export async function opText(
  src: MediaItem, text: string, x: string, y: string, size: number, color: string,
  start: number, end: number, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  const outName = "text.mp4";
  const esc = text.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
  const enable = `between(t,${start},${end})`;
  const filter = `drawtext=text='${esc}':fontcolor=${color}:fontsize=${size}:x=${x}:y=${y}:box=1:boxcolor=black@0.5:boxborderw=8:enable='${enable}'`;
  return runAndCollect(ff, [{ name: inName, data: src.blob }],
    ["-i", inName, "-vf", filter, "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "copy", outName],
    outName, `text-${src.name}`);
}

export async function opImageOverlay(
  src: MediaItem, img: MediaItem, x: number, y: number, scale: number,
  start: number, end: number, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  const imgName = `ov.${extOf(img.name, "png")}`;
  const outName = "ovimg.mp4";
  const filter = `[1:v]scale=iw*${scale}:-1[ov];[0:v][ov]overlay=${x}:${y}:enable='between(t,${start},${end})'`;
  return runAndCollect(ff,
    [{ name: inName, data: src.blob }, { name: imgName, data: img.blob }],
    ["-i", inName, "-i", imgName, "-filter_complex", filter,
      "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "copy", outName],
    outName, `overlay-${src.name}`);
}

export async function opConcat(
  a: MediaItem, b: MediaItem, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const aName = `a.${extOf(a.name, "mp4")}`;
  const bName = `b.${extOf(b.name, "mp4")}`;
  const outName = "concat.mp4";
  const filter =
    `[0:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v0];` +
    `[1:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v1];` +
    `[v0][0:a][v1][1:a]concat=n=2:v=1:a=1[v][a]`;
  return runAndCollect(ff,
    [{ name: aName, data: a.blob }, { name: bName, data: b.blob }],
    ["-i", aName, "-i", bName, "-filter_complex", filter,
      "-map", "[v]", "-map", "[a]",
      "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", outName],
    outName, `concat-${a.name}`);
}

export async function opPiP(
  base: MediaItem, ov: MediaItem, x: number, y: number, scale: number, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const aName = `a.${extOf(base.name, "mp4")}`;
  const bName = `b.${extOf(ov.name, "mp4")}`;
  const outName = "pip.mp4";
  const filter = `[1:v]scale=iw*${scale}:-1[pip];[0:v][pip]overlay=${x}:${y}`;
  return runAndCollect(ff,
    [{ name: aName, data: base.blob }, { name: bName, data: ov.blob }],
    ["-i", aName, "-i", bName, "-filter_complex", filter,
      "-map", "0:a?", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", outName],
    outName, `pip-${base.name}`);
}

export async function opFilter(
  src: MediaItem, kind: "grayscale" | "sepia" | "invert" | "blur" | "vintage" | "bright" | "contrast", ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  const outName = "fx.mp4";
  const map: Record<string, string> = {
    grayscale: "hue=s=0",
    sepia: "colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131",
    invert: "negate",
    blur: "boxblur=10:1",
    vintage: "curves=vintage",
    bright: "eq=brightness=0.15",
    contrast: "eq=contrast=1.4",
  };
  return runAndCollect(ff, [{ name: inName, data: src.blob }],
    ["-i", inName, "-vf", map[kind], "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "copy", outName],
    outName, `${kind}-${src.name}`);
}

export async function opVolume(
  src: MediaItem, gain: number, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  const outName = "vol.mp4";
  return runAndCollect(ff, [{ name: inName, data: src.blob }],
    ["-i", inName, "-af", `volume=${gain}`, "-c:v", "copy", "-c:a", "aac", outName],
    outName, `vol-${src.name}`);
}

export async function opExtractAudio(
  src: MediaItem, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  const outName = "audio.mp3";
  return runAndCollect(ff, [{ name: inName, data: src.blob }],
    ["-i", inName, "-vn", "-acodec", "libmp3lame", "-q:a", "2", outName],
    outName, `audio-${src.name}.mp3`);
}

export async function opReplaceAudio(
  src: MediaItem, audio: MediaItem, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const vName = `v.${extOf(src.name, "mp4")}`;
  const aName = `a.${extOf(audio.name, "mp3")}`;
  const outName = "merged.mp4";
  return runAndCollect(ff,
    [{ name: vName, data: src.blob }, { name: aName, data: audio.blob }],
    ["-i", vName, "-i", aName, "-c:v", "copy", "-c:a", "aac", "-map", "0:v:0", "-map", "1:a:0", "-shortest", outName],
    outName, `audio-${src.name}`);
}

/**
 * Burn-in subtitles from an SRT string. Styles can be tweaked via force_style.
 */
export async function opSubtitles(
  src: MediaItem, srt: string, fontSize: number, color: string, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  const srtName = "subs.srt";
  const outName = "subs.mp4";
  // Write SRT directly via writeFile (string supported)
  await ff.writeFile(srtName, new TextEncoder().encode(srt));
  // Map common color names to ASS &HBBGGRR& (alpha 00)
  const colorMap: Record<string, string> = {
    white: "&H00FFFFFF", yellow: "&H0000FFFF", black: "&H00000000",
    red: "&H000000FF", green: "&H0000FF00", cyan: "&H00FFFF00",
  };
  const primary = colorMap[color.toLowerCase()] ?? "&H00FFFFFF";
  const style = `FontName=Sans,FontSize=${fontSize},PrimaryColour=${primary},BorderStyle=1,Outline=2,Shadow=0`;
  const args = [
    "-i", inName,
    "-vf", `subtitles=${srtName}:force_style='${style}'`,
    "-map", "0:v:0", "-map", "0:a?",
    "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "copy", outName,
  ];
  try {
    const result = await runAndCollect(ff, [{ name: inName, data: src.blob }], args, outName, `subs-${src.name}`);
    try { await ff.deleteFile(srtName); } catch { /* noop */ }
    return result;
  } catch (e) {
    try { await ff.deleteFile(srtName); } catch { /* noop */ }
    throw e;
  }
}

export interface ExportOptions {
  resolution?: "source" | "2160" | "1440" | "1080" | "720" | "480" | "360";
  quality?: "high" | "medium" | "low";
  fps?: number;
}

function crfFor(q: ExportOptions["quality"]): string {
  if (q === "high") return "18";
  if (q === "low") return "28";
  return "23";
}

function scaleFilter(resolution: ExportOptions["resolution"]): string | null {
  if (!resolution || resolution === "source") return null;
  const h = parseInt(resolution, 10);
  return `scale=-2:${h}`;
}

export async function opExport(
  src: MediaItem,
  format: "mp4" | "webm" | "mov" | "gif" | "mkv" | "mp3" | "wav",
  ctx: OpContext = {},
  opts: ExportOptions = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  const outName = `export.${format}`;
  const crf = crfFor(opts.quality);
  const vf = scaleFilter(opts.resolution);
  const fps = opts.fps && opts.fps > 0 ? ["-r", String(opts.fps)] : [];
  const vfArg = vf ? ["-vf", vf] : [];
  let args: string[];
  switch (format) {
    case "mp4":
      args = ["-i", inName, ...vfArg, "-c:v", "libx264", "-preset", "fast", "-crf", crf, "-pix_fmt", "yuv420p", ...fps, "-c:a", "aac", "-b:a", "192k", outName]; break;
    case "webm":
      args = ["-i", inName, ...vfArg, "-c:v", "libvpx", "-b:v", opts.quality === "high" ? "2M" : opts.quality === "low" ? "500k" : "1M", ...fps, "-c:a", "libvorbis", outName]; break;
    case "mov":
      args = ["-i", inName, ...vfArg, "-c:v", "libx264", "-preset", "fast", "-crf", crf, ...fps, "-c:a", "aac", outName]; break;
    case "mkv":
      args = ["-i", inName, ...vfArg, "-c:v", "libx264", "-preset", "fast", "-crf", crf, ...fps, "-c:a", "aac", outName]; break;
    case "gif": {
      const gfps = opts.fps || 15;
      const gh = opts.resolution && opts.resolution !== "source" ? parseInt(opts.resolution, 10) : 480;
      args = ["-i", inName, "-vf", `fps=${gfps},scale=-2:${gh}:flags=lanczos`, outName]; break;
    }
    case "mp3":
      args = ["-i", inName, "-vn", "-acodec", "libmp3lame", "-q:a", opts.quality === "high" ? "0" : opts.quality === "low" ? "5" : "2", outName]; break;
    case "wav":
      args = ["-i", inName, "-vn", "-acodec", "pcm_s16le", outName]; break;
  }
  return runAndCollect(ff, [{ name: inName, data: src.blob }], args, outName, `export-${src.name.replace(/\.[^.]+$/, "")}.${format}`);
}

// ─── Phase 3: transitions, color grading, multi-concat ─────────

export async function opTransition(
  a: MediaItem, b: MediaItem, kind: string, duration: number, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const aName = `a.${extOf(a.name, "mp4")}`;
  const bName = `b.${extOf(b.name, "mp4")}`;
  const outName = "xfade.mp4";
  const aDur = a.duration && a.duration > 0 ? a.duration : 5;
  const offset = Math.max(0, aDur - duration);
  const filter =
    `[0:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v0];` +
    `[1:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v1];` +
    `[v0][v1]xfade=transition=${kind}:duration=${duration}:offset=${offset.toFixed(3)}[v];` +
    `[0:a][1:a]acrossfade=d=${duration}[a]`;
  return runAndCollect(ff,
    [{ name: aName, data: a.blob }, { name: bName, data: b.blob }],
    ["-i", aName, "-i", bName, "-filter_complex", filter,
      "-map", "[v]", "-map", "[a]",
      "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", outName],
    outName, `xfade-${a.name}`);
}

export interface ColorGrade {
  brightness?: number;
  contrast?: number;
  saturation?: number;
  gamma?: number;
}

export async function opColorGrade(
  src: MediaItem, g: ColorGrade, ctx: OpContext = {}
): Promise<MediaItem> {
  const ff = await prepare(ctx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  const outName = "grade.mp4";
  const parts: string[] = [];
  if (g.brightness !== undefined) parts.push(`brightness=${g.brightness}`);
  if (g.contrast !== undefined) parts.push(`contrast=${g.contrast}`);
  if (g.saturation !== undefined) parts.push(`saturation=${g.saturation}`);
  if (g.gamma !== undefined) parts.push(`gamma=${g.gamma}`);
  const vf = parts.length ? `eq=${parts.join(":")}` : "null";
  return runAndCollect(ff, [{ name: inName, data: src.blob }],
    ["-i", inName, "-vf", vf, "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "copy", outName],
    outName, `graded-${src.name}`);
}

export async function opConcatMany(
  clips: MediaItem[], ctx: OpContext = {}
): Promise<MediaItem> {
  if (clips.length < 2) throw new Error("Need at least 2 clips to join");
  const ff = await prepare(ctx);
  const inputs = clips.map((c, i) => ({ name: `c${i}.${extOf(c.name, "mp4")}`, data: c.blob }));
  const inArgs: string[] = [];
  inputs.forEach((i) => { inArgs.push("-i", i.name); });
  const normParts: string[] = [];
  const concatLabels: string[] = [];
  clips.forEach((_, i) => {
    normParts.push(
      `[${i}:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v${i}]`
    );
    concatLabels.push(`[v${i}][${i}:a]`);
  });
  const filter = `${normParts.join(";")};${concatLabels.join("")}concat=n=${clips.length}:v=1:a=1[v][a]`;
  const outName = "concatN.mp4";
  return runAndCollect(ff, inputs,
    [...inArgs, "-filter_complex", filter, "-map", "[v]", "-map", "[a]",
      "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", outName],
    outName, `joined-${clips.length}clips.mp4`);
}

// ─── Phase 8: timeline audio mixdown ───────────────────────────

export interface AudioTrack {
  src: MediaItem;
  startSec: number;   // delay before audio starts
  gain?: number;      // linear gain multiplier (default 1)
}

// ─── Phase 9: auto-caption skeleton via silence detection ──────

export interface CaptionSegment {
  start: number;
  end: number;
  text: string;
}

/**
 * Run ffmpeg's silencedetect filter on the input and return non-silent
 * speech segments. Fully local, no model download required. Provides a
 * timed skeleton the user can fill in with real text.
 *
 * @param noiseDb  Silence threshold in dB (default -30)
 * @param minSilence  Min silence duration to register a gap (default 0.5s)
 */
export async function opDetectSpeechSegments(
  src: MediaItem,
  noiseDb: number = -30,
  minSilence: number = 0.5,
  ctx: OpContext = {}
): Promise<CaptionSegment[]> {
  const collected: string[] = [];
  const wrappedCtx: OpContext = {
    onProgress: ctx.onProgress,
    onLog: (m) => { collected.push(m); ctx.onLog?.(m); },
  };
  const ff = await prepare(wrappedCtx);
  const inName = `in.${extOf(src.name, "mp4")}`;
  await ff.writeFile(inName, await fetchFile(src.blob));
  try {
    await ff.exec([
      "-i", inName,
      "-af", `silencedetect=noise=${noiseDb}dB:d=${minSilence}`,
      "-f", "null", "-",
    ]);
  } finally {
    try { await ff.deleteFile(inName); } catch { /* noop */ }
  }

  const log = collected.join("\n");
  const starts: number[] = [];
  const ends: number[] = [];
  const reStart = /silence_start:\s*(-?\d+(?:\.\d+)?)/g;
  const reEnd = /silence_end:\s*(-?\d+(?:\.\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = reStart.exec(log))) starts.push(Math.max(0, parseFloat(m[1])));
  while ((m = reEnd.exec(log))) ends.push(parseFloat(m[1]));

  // Build speech segments = gaps between silences, clamped to [0, duration]
  const dur = src.duration && src.duration > 0 ? src.duration : (ends[ends.length - 1] ?? 0) + 5;
  const segs: CaptionSegment[] = [];
  let cursor = 0;
  // pair (silence_start[i], silence_end[i]) chronologically
  const pairs = Math.min(starts.length, ends.length);
  for (let i = 0; i < pairs; i++) {
    const sStart = starts[i];
    const sEnd = ends[i];
    if (sStart > cursor + 0.2) {
      segs.push({ start: cursor, end: sStart, text: "…" });
    }
    cursor = sEnd;
  }
  if (cursor < dur - 0.2) segs.push({ start: cursor, end: dur, text: "…" });
  // Drop ultra-short blips
  return segs.filter((s) => s.end - s.start >= 0.4);
}


/**
 * Mix one or more delayed/gain-adjusted audio sources over a video's existing
 * audio. The video's audio is preserved at gain=1 and the timeline tracks are
 * layered on top via `amix`. Output duration matches the video.
 */
export async function opMixTimelineAudio(
  video: MediaItem, tracks: AudioTrack[], ctx: OpContext = {}
): Promise<MediaItem> {
  if (tracks.length === 0) return video;
  const ff = await prepare(ctx);
  const vName = `v.${extOf(video.name, "mp4")}`;
  const inputs: { name: string; data: Blob }[] = [{ name: vName, data: video.blob }];
  const inArgs: string[] = ["-i", vName];
  tracks.forEach((t, i) => {
    const n = `a${i}.${extOf(t.src.name, "mp3")}`;
    inputs.push({ name: n, data: t.src.blob });
    inArgs.push("-i", n);
  });

  // Build filter: each external track → adelay + volume → [aX]
  // Then amix the video's [0:a] with all [aX] using the longest duration.
  const parts: string[] = [];
  const mixLabels: string[] = ["[0:a]"];
  tracks.forEach((t, i) => {
    const ms = Math.max(0, Math.round(t.startSec * 1000));
    const gain = t.gain ?? 1;
    parts.push(`[${i + 1}:a]adelay=${ms}|${ms},volume=${gain}[a${i}]`);
    mixLabels.push(`[a${i}]`);
  });
  const total = mixLabels.length;
  parts.push(`${mixLabels.join("")}amix=inputs=${total}:duration=first:normalize=0:dropout_transition=0[aout]`);
  const filter = parts.join(";");

  const outName = "mixed.mp4";
  return runAndCollect(ff, inputs,
    [...inArgs, "-filter_complex", filter,
      "-map", "0:v:0", "-map", "[aout]",
      "-c:v", "copy", "-c:a", "aac", "-shortest", outName],
    outName, `mixed-${video.name}`);
}

