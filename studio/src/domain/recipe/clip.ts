// A clip before it is made: the size it gets, how long it takes, how many go out at once.
import type { VideoModel } from "@/domain/looks/catalog";
import { runCount } from "@/domain/recipe/batch";
import { asWritten } from "@/domain/recipe/compose";
import {
  ASPECTS,
  endWaiting,
  inUse,
  laterShots,
  type Recipe,
  type VideoSettings,
  turboAfter,
} from "@/domain/recipe/recipe";
import { ofSomebody, subjects, whose } from "@/domain/recipe/references";
import { gist } from "@/domain/recipe/script";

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
/** Whether an image a clip ends on loses its edges: it is cut to the shape of the one the clip starts from. */
export function endCut(start: Size, end: Size) {
  const [a, b] = [canvas(start), end].map((s) => s.width / s.height);
  return Math.min(a / b, b / a) < 0.95; // less is the rounding of a clip's sides
}
export function clipShape(aspect: string) {
  const { w, h } = ASPECTS.find((a) => a.label === aspect) ?? ASPECTS[0];
  return canvas({ width: w * 100, height: h * 100 });
}

/** Whether a checkpoint has a turbo merged in, by its name: it runs in few steps, and a second turbo would spoil it. */
const merged = (v: VideoSettings, video: VideoModel) =>
  !!video.models.find((m) => m.file === checkpointOf(v, video))?.turbo;

/** The checkpoint a clip runs on: from references H3 needs another, picked apart. */
export const checkpointOf = (v: VideoSettings, video: VideoModel) =>
  v.referenced ? (v.refUnet ?? video.references?.unet ?? "") : (v.unet ?? video.unet);
/** The checkpoints that can make this clip. */
export const checkpointsFor = (v: VideoSettings, video: VideoModel) =>
  video.models.filter((m) => (v.referenced ? m.references : m.frames));

/** What a clip is sampled with: the settings, and where one is not set what suits the checkpoint and the rest. */
export function sampling(v: VideoSettings, video: VideoModel) {
  const has = merged(v, video);
  const turbo = v.turbo ?? !has;
  const usual = video.qualities.find((q) => q.turbo === (turbo || has))?.steps ?? 8;
  return {
    unet: checkpointOf(v, video),
    turbo,
    steps: Math.min(v.steps ?? usual, video.max_steps),
    sampler: v.sampler ?? video.samplers[0],
    scheduler: v.scheduler ?? video.schedulers[0],
  };
}

/** The settings with another checkpoint. What was set by hand stays, but for a turbo LoRA over a merged-in one. */
export function withCheckpoint(v: VideoSettings, video: VideoModel, file: string): VideoSettings {
  const next = { ...v, turbo: turboAfter(v.turbo) };
  return v.referenced
    ? { ...next, refUnet: file === video.references?.unet ? null : file }
    : { ...next, unet: file === video.unet ? null : file };
}

type Quality = VideoModel["qualities"][number];
/** The steps and turbo of a preset, as this checkpoint has them. */
export const ofQuality = (v: VideoSettings, video: VideoModel, q: Quality) =>
  q.turbo ? { turbo: null, steps: null } : { turbo: false, steps: merged(v, video) ? q.steps : null };

/** The preset these settings are, if any. */
export function qualityOf(v: VideoSettings, video: VideoModel) {
  const { steps, turbo } = sampling(v, video);
  const has = merged(v, video);
  return video.qualities.find((q) => q.steps === steps && (has ? !turbo : q.turbo === turbo));
}

/** Seconds a clip should take before this device has made one like it. Measured on the L40S in 8 steps: 63 s for 5 s at
 * 768×768, 133 at 1024×1024 (so time grows with size to the power 1.3); in 20 steps 2.6 times that. */
export const firstGuess = (seconds: number, steps: number, { width, height }: Size) =>
  63 * ((seconds / 5) * ((width * height) / 768 ** 2)) ** 1.3 * (steps / 8) ** 1.04;

/** Why a clip cannot take what it should from its references. */
function unreferenced(r: Recipe, video: VideoModel, images: Images) {
  if (!video.references) return "this deploy has no model for references";
  if (images === "gone") return "a reference was deleted: take it out";
  if (r.video.refs.some((x) => ofSomebody(x.use) && !whose(r, x))) return "say whose a reference is";
  const n = subjects(r, asWritten).pictures.length;
  if (!n) return "add a reference, or a face photo to a person";
  return n > video.references.max ? `${n} references: at most ${video.references.max}` : null;
}
type Images = "none" | "image" | "loading" | "coming" | "gone";

/** Why these clips cannot be sent, in a few words, or null when they can. `images`: how its start image, or the images of
 * its references, are doing. */
export function clipBlocked(r: Recipe, video: VideoModel, start: Images) {
  const runs = runCount(r);
  if (start === "loading") return "loading…";
  if (start === "coming") return "its images are still being made";
  if (video.both_frames && endWaiting(r.video)) return "pick the image it starts from";
  const why = r.video.referenced && unreferenced(r, video, start);
  if (why) return why;
  if (start === "gone") return "an image it starts or ends on was deleted: pick another";
  const says =
    [...r.video.motion, ...r.video.speech].some((p) => p.on && p.t.trim()) || laterShots(r.video).length > 0;
  if (inUse(r).rows && start === "image" && !says) return "say what moves";
  if (!gist(r, { lead: [], of: {} })) return "add a phrase to generate";
  const file = checkpointOf(r.video, video);
  if (video.models.every((m) => m.file !== file)) return "its model is no longer on the volume";
  if (checkpointsFor(r.video, video).every((m) => m.file !== file))
    return "its model cannot start a clip this way: pick another under Look";
  if (runs > MAX_CLIPS) return `${runs} clips: at most ${MAX_CLIPS} at once, take out versions or seeds`;
  return null;
}
