// Putting settings back into the recipe being edited: a render's, for Reuse, and those Animate replaced, for its Undo.
import type { Render } from "@/domain/library/render";
import { parseRecipe } from "@/domain/parse";
import { moveOf, type Move } from "@/domain/recipe/camera-move";
import { backwards, motionBack, withFramed, withoutFramed } from "@/domain/recipe/framed-motion";
import {
  endWaiting,
  inUse,
  withReferences,
  type Phrase,
  type Recipe,
  type Reference,
} from "@/domain/recipe/recipe";
import { ofSomebody, rehomed } from "@/domain/recipe/references";

/** The recipe with what a clip was made with. Only what it was made of comes back: from an image, the people and the scene
 * written now stay; from references they are part of it, also under a prompt by hand. The image settings always stay. */
export function clipReused(now: Recipe, clip: Render): Recipe {
  const { video, cast, scene, together, wording, idea } = parseRecipe(clip.recipe);
  // an end left over in a clip from words was not used, and would wait for a start now
  const end = endWaiting(video) ? null : video.end;
  const next = { ...now, mode: "video" as const, video: { ...video, end, seed: clip.seed, count: 1 } };
  if (video.referenced || inUse(next).picture) return { ...next, cast, scene, together, wording, idea };
  return { ...next, video: { ...next.video, refs: rehomed(video.refs, cast, now.cast) } };
}

/** An image's recipe as it goes into the editor: what the next clip is set to, and the album worked in, stay. */
export const imageReused = (now: Recipe, image: Recipe): Recipe => ({
  ...image,
  mode: "image",
  video: { ...now.video, refs: rehomed(now.video.refs, now.cast, image.cast) },
  album: now.album,
});

/** The next clip taking something from an image, a person to begin with; one it takes from already is there once. `id`:
 * the new reference's, to take it back by. */
export const referring = (now: Recipe, image: string, id: string = crypto.randomUUID()): Recipe => ({
  ...now,
  mode: "video",
  video: {
    ...withReferences(now.video, true),
    refs: now.video.refs.some((x) => x.image === image)
      ? now.video.refs
      : [...now.video.refs, { ...reference(now, image), id }],
  },
});

/** That undone: only what it added goes, the other references stay as they are by now. */
export const unreferred = (now: Recipe, { mode, video }: Recipe, id: string): Recipe => ({
  ...now,
  mode,
  video: {
    ...withReferences(now.video, video.referenced),
    refs: now.video.refs.filter((x) => x.id !== id),
  },
});

/** The first person no image shows yet. */
const unshown = ({ cast, video }: Recipe) =>
  cast.find((c) => !c.face && !video.refs.some((x) => x.use === "person" && x.who === c.id));

/** A reference as it is added: of the first person nothing shows yet, and once everybody is shown, a place. */
export function reference(r: Recipe, image: string): Reference {
  const who = unshown(r);
  return { ...refer(image, who ? "person" : "place"), who: who?.id ?? null };
}
/** A reference put to a use, nobody's yet. */
export const refer = (image: string, use: Reference["use"]): Reference => ({
  id: crypto.randomUUID(),
  image,
  use,
  who: null,
  is: "",
});

/** A reference put to another use. One of somebody needs whose it is: whom nothing shows yet, or the first person. */
export const reused = (r: Recipe, x: Reference, use: Reference["use"]): Reference => ({
  ...x,
  use,
  who: x.who ?? (ofSomebody(use) ? (unshown(r) ?? r.cast[0]).id : null),
});

/** The recipe without what framing another image put into Motion. */
export const unframed = (r: Recipe): Recipe => ({
  ...r,
  video: { ...r.video, motion: withoutFramed(r.video.motion) },
});

/** The next clip started from an image: what was written by hand was for another, and so was the end, but for one that was
 * picked first and waits for its start. */
export const animated = (now: Recipe, start: string): Recipe => ({
  ...now,
  mode: "video",
  video: { ...withReferences(unframed(now).video, false), start, end: endWaiting(now.video), written: null },
});

/** The next clip ending on an image, started from the one it starts from already, or from one still to pick. Cuts go: H3
 * draws one path to the end. */
export const ending = (now: Recipe, end: string): Recipe => ({
  ...now,
  mode: "video",
  video: { ...withReferences(now.video, false), end, shots: [], written: null },
});

/** Its start and its end the other way round. */
export const turned = (now: Recipe): Recipe => ({
  ...now,
  video: {
    ...now.video,
    start: now.video.end,
    end: now.video.start,
    motion: backwards(now.video.motion),
    written: null,
  },
});

/** An end undone: the one before comes back, with the cuts and the prompt by hand it took out. A start picked since stays, and
 * with it that the clip is made from an image. */
export function unended(now: Recipe, before: Recipe): Recipe {
  const { start, shots, written, loras } = now.video;
  const since = !!start && start !== before.video.start;
  return {
    ...now,
    mode: since ? now.mode : before.mode,
    video: {
      ...withReferences(now.video, !since && before.video.referenced),
      start: start ?? before.video.start,
      loras: !since && before.video.referenced ? castLoras(now, before) : loras,
      end: before.video.end,
      shots: shots.length ? shots : before.video.shots,
      written: written ?? before.video.written,
    },
  };
}

/** The next clip from an image framed as its start: `move` is how the camera goes from there, in place of one picked before, and
 * `different` what has changed by the end. With an `end` it lands on that image too, which a move picked before goes along with.
 * What the pair before it put into Motion goes. */
export function paired(
  now: Recipe,
  ends: { start: string; end: string | null },
  how: { move: Move | null; different: string },
): Recipe {
  const { motion: had } = now.video;
  const motion = withFramed(how.move && !ends.end ? had.filter((p) => !moveOf(p.t)) : had, how);
  const from = animated(now, ends.start); // which keeps an end that was picked first
  const next = ends.end ? ending(from, ends.end) : from;
  return { ...next, video: { ...next.video, motion } };
}

const withMotion = (r: Recipe, motion: Phrase[]): Recipe => ({ ...r, video: { ...r.video, motion } });

/** That undone, but for a start or an end picked since. What it put into Motion goes, the rest there stays. */
export function unpaired(now: Recipe, before: Recipe, made: Recipe): Recipe {
  const { start, end, motion } = made.video;
  if (now.video.start !== start || now.video.end !== end) return now;
  const back = unended(unstarted(now, before), before);
  return withMotion(back, motionBack(now.video.motion, before.video.motion, motion));
}

/** Turned round, undone, unless another start or end was picked since. */
export function unturned(now: Recipe, before: Recipe) {
  if (now.video.start !== before.video.end || now.video.end !== before.video.start) return now;
  const had = before.video.motion;
  return withMotion(unstarted(now, before), motionBack(now.video.motion, had, backwards(had)));
}

/** The LoRAs as they are now, with the characters' of before in the place, strength and switch they had: those follow the images
 * a clip is made from. */
function castLoras(now: Recipe, before: Recipe) {
  const loras = now.video.loras.filter((l) => !l.from);
  let at = 0; // after the last one before it that is still there
  for (const l of before.video.loras) {
    const here = l.from ? -1 : loras.findIndex((x) => !x.from && x.name === l.name);
    if (l.from) loras.splice(at++, 0, l);
    else if (here !== -1) at = here + 1;
  }
  return loras;
}

const unstarted = (now: Recipe, before: Recipe): Recipe => ({
  ...now,
  mode: before.mode,
  video: {
    ...withReferences(now.video, before.video.referenced),
    start: before.video.start,
    end: before.video.end,
    written: now.video.written ?? before.video.written,
    loras: castLoras(now, before),
  },
});

/** Animate undone. What was written since stays, the order of the LoRAs too; the characters' LoRAs, which follow the
 * start image, come back with the place, strength and switch they had. */
export function unanimated(now: Recipe, before: Recipe): Recipe {
  const had = before.video.motion;
  return withMotion(unstarted(now, before), motionBack(now.video.motion, had, withoutFramed(had)));
}
