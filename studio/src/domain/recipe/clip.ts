// A clip before it is made: the size it gets, how long it takes, how many go out at once.
import type { VideoModel } from "@/domain/looks/catalog";
import { runCount } from "@/domain/recipe/batch";
import { compose } from "@/domain/recipe/compose";
import { ASPECTS, type Recipe, type VideoSettings } from "@/domain/recipe/recipe";

type Size = { width: number; height: number };

/** One Generate sends at most this many: each is a minute or more of GPU. */
export const MAX_CLIPS = 4;

const AREA = 768 * 1344;
const side = (v: number) => Math.max(32, Math.round(v / 32) * 32);
/** The size H3 draws a shape at, as graphs.canvas on the server. */
export function canvas({ width, height }: Size): Size {
  const s = Math.min(768 / Math.min(width, height), Math.sqrt(AREA / (width * height)));
  return { width: side(width * s), height: side(height * s) };
}
export function clipShape(aspect: string) {
  const { w, h } = ASPECTS.find((a) => a.label === aspect) ?? ASPECTS[0];
  return canvas({ width: w * 100, height: h * 100 });
}

/** What a clip is sampled with: the settings, and where one is not set what goes with the rest. */
export function sampling({ unet, turbo, steps, sampler, scheduler }: VideoSettings, video: VideoModel) {
  const usual = video.qualities.find((q) => q.turbo === turbo)?.steps ?? 8;
  return {
    unet: unet ?? video.unet,
    turbo,
    steps: Math.min(steps ?? usual, video.max_steps),
    sampler: sampler ?? video.samplers[0],
    scheduler: scheduler ?? video.schedulers[0],
  };
}

/** The settings with another checkpoint, and the steps and turbo that suit it: one with a turbo merged in runs in few
 * steps, and a second turbo on top would spoil it. */
export const withCheckpoint = (v: VideoSettings, video: VideoModel, file: string): VideoSettings => {
  const merged = !!video.models.find((m) => m.file === file)?.turbo;
  const steps = merged ? (video.qualities.find((q) => q.turbo)?.steps ?? null) : null;
  return { ...v, unet: file === video.unet ? null : file, turbo: !merged, steps };
};

/** The preset these settings are, if any: a named pair of steps and turbo. */
export const qualityOf = (v: VideoSettings, video: VideoModel) => {
  const { steps, turbo } = sampling(v, video);
  return video.qualities.find((q) => q.steps === steps && q.turbo === turbo);
};

/** Seconds a clip should take before this device has made one like it. Measured on the L40S in 8 steps: 63 s for 5 s at
 * 768×768, 133 at 1024×1024 (so time grows with size to the power 1.3); in 20 steps 2.6 times that. */
export const firstGuess = (seconds: number, steps: number, { width, height }: Size) =>
  63 * ((seconds / 5) * ((width * height) / 768 ** 2)) ** 1.3 * (steps / 8) ** 1.04;

/** Why these clips cannot be sent, in a few words, or null when they can. `start`: how its start image is doing. */
export function clipBlocked(r: Recipe, video: VideoModel, start: "none" | "image" | "loading" | "gone") {
  const runs = runCount(r);
  if (start === "loading") return "loading…";
  if (start === "gone") return "its start image was deleted: pick another";
  if (start === "image" && !r.video.motion.some((p) => p.on && p.t.trim())) return "say what moves";
  if (!compose(r, { lead: [], of: {} })) return "add a phrase to generate";
  if (video.models.every((m) => m.file !== (r.video.unet ?? video.unet)))
    return "its model is no longer on the volume";
  if (runs > MAX_CLIPS) return `${runs} clips: at most ${MAX_CLIPS} at once, take out versions or seeds`;
  return null;
}
