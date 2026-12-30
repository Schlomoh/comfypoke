// What is being built: the people in the picture and its scene as rows of phrases, the model settings
// and the LoRAs. A phrase is one idea; its versions are alternatives, each rendered separately.
import type { Gender } from "@/domain/presets/gender";
import type { ClipRow, PersonRow, SceneRow } from "@/domain/recipe/rows";

export type Phrase = { id: string; t: string; on: boolean; versions: string[] };
export type Side = "left" | "center" | "right";
export type Depth = "auto" | "front" | "back";
export const SIDES: Side[] = ["left", "center", "right"];
export const MAX_PEOPLE = 5;
// savedId links a person to a saved character (a scene to a saved scene); null is a new one. face is a
// photo stored on this device (data/db/faces.ts) whose identity the render keeps; null is none.
export type Person = {
  id: string;
  name: string;
  savedId: string | null;
  side: Side[];
  depth: Depth;
  gender: Gender;
  face: string | null;
} & Record<PersonRow, Phrase[]>;
export type Scene = { name: string; savedId: string | null } & Record<SceneRow, Phrase[]>;
/** Something one person does with another: the phrase is said of `from`, its them and their are `to`. */
export type Interaction = Phrase & { from: string; to: string };
/** `from`: the saved character it came with (domain/looks/loras.ts); none for the stack's own. */
export type StackLora = { name: string; strength: number; on: boolean; from?: string };

export const phrase = (t: string, versions: string[] = []): Phrase => ({
  id: crypto.randomUUID(),
  t,
  on: true,
  versions,
});
export const newPerson = (name: string): Person => ({
  id: crypto.randomUUID(),
  name,
  savedId: null,
  side: [],
  depth: "auto",
  gender: "woman",
  face: null,
  who: [],
  look: [],
  wear: [],
  doing: [],
});
const emptyScene = (): Scene => ({
  name: "",
  savedId: null,
  others: [],
  where: [],
  shot: [],
  style: [],
  extra: [],
});

export const ASPECTS = [
  { label: "1:1", w: 1, h: 1 },
  { label: "4:5", w: 4, h: 5 },
  { label: "2:3", w: 2, h: 3 },
  { label: "9:16", w: 9, h: 16 },
  { label: "3:2", w: 3, h: 2 },
  { label: "16:9", w: 16, h: 9 },
] as const;
/** What H3 speaks reliably, by its makers' list. */
export const LANGUAGES = [
  "English",
  "German",
  "French",
  "Spanish",
  "Italian",
  "Portuguese",
  "Russian",
  "Arabic",
  "Chinese",
  "Japanese",
  "Korean",
] as const;
export const MEGAPIXELS = [0.25, 0.5, 1, 1.5, 2] as const;

/** Pixels for an aspect at a megapixel count as ComfyUI counts them (1024×1024 each), sides in
 *  multiples of 16 within what the server accepts. At 1 MP this is the 1024×1024 the models train at. */
const side = (v: number) => Math.max(256, Math.min(2048, Math.round(v / 16) * 16));

export function size(aspect: string, mp: number) {
  const a = ASPECTS.find((x) => x.label === aspect) ?? ASPECTS[0];
  const w = Math.sqrt((mp * 1024 * 1024 * a.w) / a.h);
  return { width: side(w), height: side((w * a.h) / a.w) };
}

/** The nearest aspect and megapixel setting for a render's pixel size, for Reuse of renders without a recipe. */
export function fromSize(width: number, height: number) {
  const ratio = Math.log(width / height);
  const aspect = ASPECTS.toSorted(
    (x, y) => Math.abs(Math.log(x.w / x.h) - ratio) - Math.abs(Math.log(y.w / y.h) - ratio),
  )[0];
  const mp = (width * height) / (1024 * 1024);
  return { aspect: aspect.label, mp: MEGAPIXELS.toSorted((x, y) => Math.abs(x - mp) - Math.abs(y - mp))[0] };
}

export type Recipe = {
  idea?: string; // what was typed in the Scene box and not sorted into the rows yet: sent as it is
  // how the rows become sentences (compose.ts). 2: the look and framing first. Without it as they were before, so that an
  // old recipe still makes its picture
  wording?: 1 | 2;
  cast: Person[];
  scene: Scene;
  together: Interaction[];
  unet: string;
  family: string | null; // null: the family the model list suggests for unet
  negative: string;
  aspect: string;
  mp: number;
  seed: number | null; // null: a new random seed per render
  steps: number | null; // null: the model's default
  cfg: number | null;
  loras: StackLora[];
  count: number; // seeds: every version renders once per seed
  sameSeed: boolean; // the versions share their seeds, so only the changed phrase differs between them
  stopAfter: boolean; // the GPU stops once the queue this sends is done
  upscale: UpscaleSettings;
  finish: FinishSettings | null; // a second, light pass over each render with a saved setup
  facePass: number | null; // the face redrawn at 1024 at this strength after each render, unless a face photo is on
  likeness: "drawn" | "swap"; // how a face photo gets into a render: drawn in from the start, or by a head swap after it
  place: string | null; // the picture a render is set in, by its render's id
  draft: boolean; // render small and quick (DRAFT_MP), to find a direction; a draft is made big from the library
  album?: string; // the library folder new renders go into (domain/library/albums.ts); none is the top level
  mode: "image" | "video"; // what Generate makes; each keeps its own settings, the people and the scene are shared
  video: VideoSettings;
};
/** What a reference image gives a clip. */
export const USES = [
  { value: "person", label: "Person" },
  { value: "outfit", label: "Outfit" },
  { value: "place", label: "Place" },
  { value: "object", label: "Object" },
  { value: "style", label: "Style" },
] as const;
/** An image a clip takes something from: a render by its id, `who` of the cast it is of or for, and words of one's own. */
export type Reference = {
  id: string;
  image: string;
  use: (typeof USES)[number]["value"];
  who: string | null;
  is: string;
};
/** What a clip is made with. `start`: the image it starts from, by its render's id; null makes it from words alone.
 * `referenced`: from words and what `refs` show instead (domain/recipe/references.ts); `start` waits meanwhile. */
export type VideoSettings = {
  start: string | null;
  referenced: boolean;
  refs: Reference[];
  refUnet: string | null; // the checkpoint for references, which is another; null: the deploy's own
  loras: StackLora[];
  end: string | null; // the image it ends on, by its render id; picked first, it waits for one to start from
  shots: LaterShot[]; // what it cuts to after the rows' own shot
  keep: string | null; // what of that image stays as it is, in words; null is the usual (KEEP in domain/recipe/script.ts)
  language: string; // what is spoken in it
  written: string | null; // the whole prompt by hand, in place of every row; null while the rows make it
  seconds: number;
  unet: string | null; // null: the deploy's own checkpoint
  turbo: boolean | null; // with the turbo LoRA, for few steps; null: unless the checkpoint has one merged in
  steps: number | null; // null: what goes with the turbo LoRA, or without it
  sampler: string | null; // null: the usual one
  scheduler: string | null;
  aspect: string; // of a clip from words; one from an image has the image's
  seed: number | null;
  count: number;
} & Record<ClipRow, Phrase[]>;
/** A shot after a cut: what happens in it, how close it is (a label of the camera's Distance), and for how long. */
export type LaterShot = { id: string; text: string; view: string | null; seconds: number };
export const LATER_SHOTS = 2;
export const SHOT_SECONDS = [2, 3, 4, 5] as const;
/** As graphs.LENGTHS and graphs.QUALITY on the server. */
export const CLIP_SECONDS = [5, 8, 10] as const;
/** The turbo setting as the checkpoint changes: on by hand becomes on by itself, which leaves it out over a merged-in one. */
export const turboAfter = (turbo: boolean | null) => turbo && null;
/** The settings with the clip made from references, or not: its checkpoint changes with that. */
export const withReferences = (v: VideoSettings, referenced: boolean): VideoSettings =>
  v.referenced === referenced ? v : { ...v, referenced, turbo: turboAfter(v.turbo) };
/** The image a clip has as its first frame, if any. */
export const startOf = (v: VideoSettings) => (v.referenced ? null : v.start);
/** The shots after the first that say something. */
export const laterShots = (v: VideoSettings) => (v.shots ?? []).filter((s) => s.text.trim());
/** The image a clip ends on, if any. H3 draws one path to it: a clip with cuts has none. */
export const endOf = (v: VideoSettings) => (startOf(v) && !laterShots(v).length ? (v.end ?? null) : null);
/** The image a clip is to end on while nothing is picked that it starts from: it cannot be made yet. */
export const endWaiting = (v: VideoSettings) =>
  v.referenced || v.start || laterShots(v).length ? null : (v.end ?? null);
/** Which rows the next Generate reads: a clip from an image leaves the picture's out, as the image already shows them. */
export function inUse(r: Recipe) {
  const clip = r.mode === "video"; // a recipe from before clips has neither field
  const rows = clip && (r.video.written ?? null) === null; // written by hand, no row is read
  return { clip, rows, picture: !clip || (rows && !startOf(r.video)) };
}
/** Whether there is somebody besides the cast: people told of in a few words, with no tab of their own. */
export const amongOthers = (r: Recipe) => (r.scene.others ?? []).some((p) => p.on && p.t.trim());
/** The seeds of the mode it is in, and the recipe with them changed. */
export const seedsOf = (r: Recipe) => {
  const { seed, count } = inUse(r).clip ? r.video : r;
  return { seed, count };
};
export const withSeeds = (r: Recipe, change: Partial<ReturnType<typeof seedsOf>>): Recipe =>
  inUse(r).clip ? { ...r, video: { ...r.video, ...change } } : { ...r, ...change };
export const DRAFT_MP = 0.5;
/** setup: a saved setup's id (domain/looks/setup.ts); strength: how much of the render it may repaint. */
export type FinishSettings = { setup: string; strength: number };
/** How strongly the face pass may redraw the face (graphs.FACE_PASS on the server). */
export const FACE_PASS = { min: 0.15, max: 0.6, default: 0.35 };
// auto: every new render is upscaled once it is stored; prompt "" upscales without a retouch
export type UpscaleSettings = { auto: boolean; megapixels: number; prompt: string; denoise: number };

export const EMPTY: Recipe = {
  wording: 2,
  cast: [{ ...newPerson("Person 1"), id: "p1" }],
  scene: emptyScene(),
  together: [],
  unet: "krea2_turbo_bf16.safetensors",
  family: null,
  negative: "blurry, washed out, plastic skin",
  aspect: "4:5",
  mp: 1,
  seed: null,
  steps: null,
  cfg: null,
  loras: [],
  count: 1,
  sameSeed: true,
  stopAfter: false,
  upscale: { auto: false, megapixels: 4, prompt: "", denoise: 0.3 },
  finish: null,
  facePass: null,
  likeness: "drawn",
  place: null,
  draft: false,
  mode: "image",
  video: {
    start: null,
    referenced: false,
    refs: [],
    refUnet: null,
    end: null,
    shots: [],
    keep: null,
    language: "English",
    written: null,
    motion: [],
    speech: [],
    sound: [],
    music: [],
    loras: [],
    seconds: 5,
    unet: null,
    turbo: null,
    steps: null,
    sampler: null,
    scheduler: null,
    aspect: "4:5",
    seed: null,
    count: 1,
  },
};

/** Renders and recipes from before the model list knew only "turbo" and "raw". */
export const legacyUnet = (model?: string) =>
  model === "raw" ? "krea2_raw_bf16.safetensors" : "krea2_turbo_bf16.safetensors";
