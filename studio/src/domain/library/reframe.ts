// Framing a picture anew (features/frame/reframe.tsx): what a frame over it, or past its edges, cuts out, what is then done to
// the cut, and what the picture says in words.
import type { Frame } from "@/domain/library/frame";
import type { Render } from "@/domain/library/render";
import { parseRecipe } from "@/domain/parse";
import { frameOf } from "@/domain/recipe/camera";
import { cap, compose, verbatim } from "@/domain/recipe/compose";
import { phrase, type Person } from "@/domain/recipe/recipe";

type Size = { width: number; height: number };
/** How a picture was framed out of its source: the box in the source's pixels, what it shows in words, and
 * what was changed at what strength. `said` is kept
 * also when it was not sent: the images it is known from may be deleted. */
export type Reframe = { box: Frame; said?: string; different?: string; strength?: number };

const AREA = 1024 * 1024;
const LEAST = 256; // pixels a side
const LONGEST = 3; // as long as wide

/** The room a frame has: the picture, or with `past` half its size more on every side. `x`, `y`: where the picture sits. */
export const roomOf = ({ width, height }: Size, past: boolean) =>
  past
    ? { width: 2 * width, height: 2 * height, x: width / 2, y: height / 2 }
    : { width, height, x: 0, y: 0 };

/** The cut in the picture's whole pixels, and whether it reaches past the edges. */
export function cutOf(f: Frame, at: { x: number; y: number }, size: Size) {
  // each edge rounded, not its length: a frame along the picture's edge would else reach a pixel past it
  const [x, y] = [Math.round(f.x - at.x), Math.round(f.y - at.y)];
  const [w, h] = [Math.round(f.x - at.x + f.w) - x, Math.round(f.y - at.y + f.h) - y];
  return { box: { x, y, w, h }, past: x < 0 || y < 0 || x + w > size.width || y + h > size.height };
}

/** The size a frame comes back from the GPU at, as graphs.framed. */
export function framed({ w, h }: Frame): Size {
  const s = Math.sqrt(AREA / (w * h));
  const side = (v: number) => Math.max(256, Math.round((v * s) / 16) * 16);
  return { width: side(w), height: side(h) };
}

export type Cut = { box: Frame; past: boolean };
export type Ask = { said: string; different: string };
/** What is done to a cut: drawn past the edges, sharpened when it is small, changed when something is to be different. With
 * none of it, cutting it out is all, and needs no GPU. */
export function workOn({ box, past }: Cut, { different }: Ask) {
  const out = framed(box);
  const work = {
    fill: past,
    sharpen: box.w * box.h < 0.9 * out.width * out.height, // as graphs.SOFT
    change: !!different.trim(),
  };
  // measured on a warm L40S on 2026-12-29, loading its models included
  const seconds = (work.fill ? 14 : 0) + (work.sharpen ? 9 : 0) + (work.change ? 8 : 0);
  return { ...work, any: seconds > 0, seconds };
}

/** Whether a frame is all of the picture and no more. */
export const isWhole = ({ box, past }: Cut, size: Size) =>
  !past && box.w >= size.width - 1 && box.h >= size.height - 1;

/** Why a frame cannot be cut, in a few words, or null. */
export function cutBlocked({ box, past }: Cut, size: Size, ask: Ask) {
  const { x, y, w, h } = box;
  if (Math.min(w, h) < LEAST) return `${w}×${h} pixels: too small, make the frame larger`;
  if (Math.max(w, h) > LONGEST * Math.min(w, h)) return "too long: pick another shape";
  const wide = Math.min(x + w, size.width) - Math.max(x, 0);
  const high = Math.min(y + h, size.height) - Math.max(y, 0);
  if (Math.max(0, wide) * Math.max(0, high) < 0.2 * w * h) return "keep more of the picture in the frame";
  if ((past || ask.different.trim()) && !ask.said.trim()) return "say what the picture shows";
  return null;
}
/** The same for one framed on its own, which has to come out as another picture. */
export const reframeBlocked = (cut: Cut, size: Size, ask: Ask) =>
  cutBlocked(cut, size, ask) ??
  (isWhole(cut, size) && !ask.different.trim() ? "frame a part of it, or go past its edges" : null);

/** What is sent as the prompt: what is different first, then what the picture shows. */
export const wordsOf = ({ said, different }: Ask) =>
  [different, said]
    .map(verbatim)
    .filter(Boolean)
    .map((s) => `${s}.`)
    .join(" ");

type Worn = { name: string; who?: string; outfit: string[] };
/** What an edit put on people: each by name and saved character. */
const wornIn = ({ edit: e }: Render): Worn[] => [
  ...(e?.people ?? []).flatMap(({ name, who, outfit }) => (outfit?.length ? [{ name, who, outfit }] : [])),
  // with one person dressed a People edit says it both ways
  ...(e?.dress && !e.people ? [{ name: "", who: e.dress.who, outfit: e.dress.pieces ?? [e.prompt] }] : []),
];
const isOf = (w: Worn) => (c: Person) => (w.who ? c.savedId === w.who : c.name === w.name);
/** What a repaint put in; a People edit's prompt is only its label. */
const paintedIn = ({ edit: e }: Render) => (e && !e.people && !e.dress ? [verbatim(e.prompt)] : []);

/** What a picture shows, in words, from the images it came out of, oldest first (domain/library/lineage.ts): its recipe without
 * how it was framed, which a new frame changes, with what each edit put in or on somebody. "" for a photo. */
export function pictureSaid(chain: readonly Render[]) {
  const from = chain.findLastIndex((r) => r.reframe?.said);
  const start = chain[Math.max(0, from)];
  const edits = chain.slice(from + 1);
  const worn = edits.flatMap(wornIn);
  const { said = "", different = "" } = start.reframe ?? {};
  const recipe = from < 0 && start.recipe ? parseRecipe(start.recipe) : null;
  // the clothes put on go in place of those written for whoever it was; of somebody not in the recipe they are said after it
  const strangers = worn.filter((w) => !recipe?.cast.some(isOf(w)));
  const base = () => {
    if (!recipe) return said ? wordsOf({ said, different }) : start.prompt;
    const shot = recipe.scene.shot.filter((p) => !frameOf(p.t));
    const cast = recipe.cast.map((c) => {
      const last = worn.findLast((w) => isOf(w)(c));
      return last ? { ...c, wear: last.outfit.map((t) => phrase(t)) } : c;
    });
    return compose({ ...recipe, cast, scene: { ...recipe.scene, shot } }, { lead: [], of: {} });
  };
  const after = [...edits.flatMap(paintedIn), ...strangers.map((w) => `wearing ${w.outfit.join(", ")}`)];
  return [base().trim(), ...after.filter(Boolean).map((t) => `${cap(t)}.`)].filter(Boolean).join(" ");
}
