// Reading what storage or a file holds: never trusted, and older shapes made whole. Every reader takes
// `unknown` and keeps only what has the right type.
import { GENDERS, type Gender } from "@/domain/presets/gender";
import {
  ASPECTS,
  CLIP_SECONDS,
  LANGUAGES,
  EMPTY,
  FACE_PASS,
  LATER_SHOTS,
  legacyUnet,
  MAX_PEOPLE,
  MEGAPIXELS,
  phrase,
  SHOT_SECONDS,
  SIDES,
  USES,
  type Interaction,
  type Person,
  type Phrase,
  type Recipe,
  type Reference,
  type StackLora,
  type VideoSettings,
} from "@/domain/recipe/recipe";
import { PERSON_ROWS, ROWS, SCENE_ROWS, type PictureRow } from "@/domain/recipe/rows";

type Raw = Record<string, unknown>;
export const isText = (v: unknown): v is string => typeof v === "string";
export const isRecord = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const record = (v: unknown): Raw => (isRecord(v) ? v : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const positiveOrNull = (v: unknown) => (finite(v) && v > 0 ? v : null);

const isStack = (ls: unknown): ls is StackLora[] =>
  Array.isArray(ls) &&
  ls.every((l) => isRecord(l) && isText(l.name) && finite(l.strength) && typeof l.on === "boolean");

function cleanPhrases(v: unknown): Phrase[] {
  return list(v)
    .filter(isRecord)
    .filter((p): p is Raw & { t: string } => isText(p.t) && p.t.trim() !== "")
    .map((p) => ({
      id: isText(p.id) ? p.id : crypto.randomUUID(),
      t: p.t,
      on: p.on !== false,
      versions: list(p.versions).filter(isText),
    }));
}

export function cleanRows<K extends PictureRow>(
  raw: unknown,
  rows: readonly { id: K }[],
): Record<K, Phrase[]> {
  const r = record(raw);
  return Object.fromEntries(rows.map((row) => [row.id, cleanPhrases(r[row.id])])) as Record<K, Phrase[]>;
}

// Before people and versions the prompt was eight blocks of free text. Each comma-separated part
// becomes a phrase in the row it belongs to now.
export const LEGACY_ROW: Readonly<Record<string, PictureRow>> = {
  subject: "who",
  face: "look",
  outfit: "wear",
  pose: "doing",
  setting: "where",
  camera: "shot",
  style: "style",
  extra: "extra",
};

export function fromBlocks(blocks: unknown) {
  const out = Object.fromEntries(ROWS.map((r) => [r.id, [] as Phrase[]])) as Record<PictureRow, Phrase[]>;
  for (const [id, raw] of Object.entries(record(blocks))) {
    const row = LEGACY_ROW[id];
    const b = record(raw);
    if (!row || !isText(b.text)) continue;
    const parts = id === "extra" ? [b.text.trim()] : b.text.split(",").map((x) => x.trim());
    out[row].push(...parts.filter(Boolean).map((t) => ({ ...phrase(t), on: b.on !== false })));
  }
  return out;
}

const MALE = /\b(man|men|guy|boy|male)\b/i;

/** A stored gender; before there were genders, a person is a man if their Who said so, else a woman. */
export const cleanGender = (v: unknown, who: Phrase[] = []): Gender =>
  GENDERS.find((g) => g === v) ?? (who.some((p) => MALE.test(p.t)) ? "man" : "woman");

function cleanPerson(raw: unknown, i: number): Person {
  const p = record(raw);
  const rows = cleanRows(p, PERSON_ROWS);
  const side = list(p.side);
  return {
    id: isText(p.id) ? p.id : crypto.randomUUID(),
    name: isText(p.name) && p.name.trim() ? p.name : `Person ${i + 1}`,
    savedId: isText(p.savedId) ? p.savedId : null,
    side: SIDES.filter((s) => side.includes(s)),
    depth: p.depth === "front" || p.depth === "back" ? p.depth : "auto",
    ...rows,
    gender: cleanGender(p.gender, rows.who),
    face: isText(p.face) ? p.face : null,
  };
}

/** The interactions between people who are in the picture, each from one person to another. */
function cleanTogether(v: unknown, cast: Person[]): Interaction[] {
  const ids = new Set(cast.map((c) => c.id));
  return list(v)
    .filter(isRecord)
    .flatMap((x) => {
      const [p] = cleanPhrases([x]);
      const { from, to } = x;
      return p && isText(from) && isText(to) && from !== to && ids.has(from) && ids.has(to)
        ? [{ ...p, from, to }]
        : [];
    });
}

const aspectOf = (v: unknown, other: string) => (ASPECTS.some((a) => a.label === v) && isText(v) ? v : other);
const countOf = (v: unknown) => (finite(v) ? Math.min(4, Math.max(1, Math.round(v))) : 1);

/** `quality`: "fast" or "best", until steps and turbo were set apart. */
function turboOf({ turbo, quality }: Record<string, unknown>) {
  if (typeof turbo === "boolean") return turbo;
  return quality === "best" ? false : null;
}

const cleanRefs = (v: unknown): Reference[] =>
  list(v)
    .filter(isRecord)
    .flatMap(({ id, image, use, who, is }) => {
      const known = USES.find((u) => u.value === use);
      return isText(image) && image && known
        ? [
            {
              id: isText(id) ? id : crypto.randomUUID(),
              image,
              use: known.value,
              who: isText(who) ? who : null,
              is: isText(is) ? is : "",
            },
          ]
        : [];
    });

function cleanVideo(raw: unknown): VideoSettings {
  const v = record(raw);
  return {
    start: isText(v.start) && v.start ? v.start : null,
    referenced: v.referenced === true,
    refs: cleanRefs(v.refs),
    refUnet: isText(v.refUnet) && v.refUnet ? v.refUnet : null,
    end: isText(v.end) && v.end ? v.end : null,
    shots: list(v.shots)
      .filter(isRecord)
      .slice(0, LATER_SHOTS)
      .map((s) => ({
        id: isText(s.id) ? s.id : crypto.randomUUID(),
        text: isText(s.text) ? s.text : "",
        view: isText(s.view) ? s.view : null,
        seconds: SHOT_SECONDS.find((n) => n === s.seconds) ?? 3,
      })),
    keep: isText(v.keep) ? v.keep : null,
    motion: cleanPhrases(v.motion),
    speech: cleanPhrases(v.speech),
    sound: cleanPhrases(v.sound),
    music: cleanPhrases(v.music),
    language: LANGUAGES.find((l) => l === v.language) ?? EMPTY.video.language,
    written: isText(v.written) ? v.written : null,
    loras: isStack(v.loras) ? v.loras : [],
    seconds: CLIP_SECONDS.find((s) => s === v.seconds) ?? EMPTY.video.seconds,
    unet: isText(v.unet) && v.unet ? v.unet : null,
    turbo: turboOf(v),
    steps: finite(v.steps) && v.steps >= 1 ? Math.round(v.steps) : null,
    sampler: isText(v.sampler) && v.sampler ? v.sampler : null,
    scheduler: isText(v.scheduler) && v.scheduler ? v.scheduler : null,
    aspect: aspectOf(v.aspect, EMPTY.video.aspect),
    seed: finite(v.seed) ? v.seed : null,
    count: countOf(v.count),
  };
}

const empty = (rows: object) =>
  !Object.values(rows).some((v) => Array.isArray(v) && v.some((p) => isRecord(p) && p.t));
/** Nothing written in it yet: the draft every workspace keeps. Old wording has nothing to keep there. */
const unwritten = ({ cast, scene, together, video }: Pick<Recipe, "cast" | "scene" | "together" | "video">) =>
  !video.written && [...cast, scene, video, { together }].every(empty);

/** A stored or imported recipe made whole: old fields renamed, the old blocks turned into a person and a scene. */
export function parseRecipe(raw: unknown): Recipe {
  const r = record(raw);
  const legacy = r.blocks !== undefined && r.cast === undefined ? fromBlocks(r.blocks) : null;
  const castRaw = legacy ? [{ ...legacy, name: "Person 1", savedId: r.character ?? null }] : list(r.cast);
  const sceneRaw = legacy ?? record(r.scene);
  const scene = record(r.scene);
  const up = record(r.upscale);
  const fin = record(r.finish);
  let unet = isText(r.model) ? legacyUnet(r.model) : EMPTY.unet;
  if (isText(r.unet)) unet = r.unet;
  const cast = castRaw.length ? castRaw.slice(0, MAX_PEOPLE).map(cleanPerson) : EMPTY.cast;
  const video = cleanVideo(r.video);
  const sceneIs = {
    name: isText(scene.name) ? scene.name : "",
    savedId: isText(scene.savedId) ? scene.savedId : null,
    ...cleanRows(sceneRaw, SCENE_ROWS),
  };
  const together = cleanTogether(r.together, cast);
  const fresh = unwritten({ cast, scene: sceneIs, together, video });
  return {
    ...EMPTY,
    ...(isText(r.idea) && r.idea.trim() ? { idea: r.idea } : {}),
    wording: r.wording === 2 || fresh ? 2 : 1,
    cast,
    scene: sceneIs,
    together,
    unet,
    family: isText(r.family) ? r.family : null,
    negative: isText(r.negative) ? r.negative : EMPTY.negative,
    aspect: aspectOf(r.aspect, EMPTY.aspect),
    mp: MEGAPIXELS.find((m) => m === r.mp) ?? EMPTY.mp,
    seed: finite(r.seed) ? r.seed : null,
    steps: positiveOrNull(r.steps),
    cfg: positiveOrNull(r.cfg),
    loras: isStack(r.loras) ? r.loras : [],
    count: countOf(r.count),
    sameSeed: r.sameSeed !== false,
    stopAfter: r.stopAfter === true,
    draft: r.draft === true,
    album: isText(r.album) && r.album ? r.album : undefined,
    mode: r.mode === "video" ? "video" : "image",
    video,
    upscale: {
      auto: up.auto === true,
      megapixels: [2, 4, 8].find((m) => m === up.megapixels) ?? EMPTY.upscale.megapixels,
      prompt: isText(up.prompt) ? up.prompt : "",
      denoise: finite(up.denoise) ? Math.min(0.8, Math.max(0.05, up.denoise)) : EMPTY.upscale.denoise,
    },
    facePass: finite(r.facePass) ? Math.min(FACE_PASS.max, Math.max(FACE_PASS.min, r.facePass)) : null,
    // from before there was a choice, a photo was swapped on: such a recipe still makes its picture
    likeness: r.likeness === "drawn" || (fresh && r.likeness !== "swap") ? "drawn" : "swap",
    place: isText(r.place) && r.place ? r.place : null,
    finish:
      isText(fin.setup) && fin.setup
        ? {
            setup: fin.setup,
            strength: finite(fin.strength) ? Math.min(0.8, Math.max(0.1, fin.strength)) : 0.35,
          }
        : null,
  };
}
