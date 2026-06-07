import * as Ops from "./operations";
import type { MediaItem } from "./media";
import type { OpContext } from "./operations";

export interface RecipeStep {
  at: string;
  op: string;
  params?: Record<string, unknown>;
  produced: string;
  sourceName?: string;
}

/** Ops that can be deterministically replayed against a single source. */
export const REPLAYABLE_OPS = new Set([
  "trim", "crop", "rotate", "speed", "text", "filter",
  "grade", "subs", "volume", "extractAudio", "export",
]);

/** Re-run a single recipe step against a fresh source. */
export async function runStep(
  step: RecipeStep,
  src: MediaItem,
  ctx: OpContext,
): Promise<MediaItem> {
  const p = (step.params ?? {}) as Record<string, any>;
  switch (step.op) {
    case "trim":         return Ops.opTrim(src, p.start, p.end, ctx);
    case "crop":         return Ops.opCrop(src, p.x, p.y, p.w, p.h, ctx);
    case "rotate":       return Ops.opRotate(src, p.mode, ctx);
    case "speed":        return Ops.opSpeed(src, p.factor, ctx);
    case "text":         return Ops.opText(src, p.text, p.x, p.y, p.size, p.color, p.start, p.end, ctx);
    case "filter":       return Ops.opFilter(src, p.fx, ctx);
    case "grade":        return Ops.opColorGrade(src, p.opts, ctx);
    case "subs":         return Ops.opSubtitles(src, p.srt, p.size, p.color, ctx);
    case "volume":       return Ops.opVolume(src, p.gain, ctx);
    case "extractAudio": return Ops.opExtractAudio(src, ctx);
    case "export":       return Ops.opExport(src, p.fmt, ctx, p.opts);
    default:
      throw new Error(`Cannot replay op "${step.op}" (multi-source or unsupported)`);
  }
}
