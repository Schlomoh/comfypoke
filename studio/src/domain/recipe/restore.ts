// Putting settings back into the recipe being edited: a render's, for Reuse, and those Animate replaced, for its Undo.
import type { Render } from "@/domain/library/render";
import { parseRecipe } from "@/domain/parse";
import { inUse, withReferences, type Recipe, type Reference } from "@/domain/recipe/recipe";
import { ofSomebody } from "@/domain/recipe/references";

/** The recipe with what a clip was made with. Only what it was made of comes back: from an image, the people and the scene
 * written now stay; from references they are part of it, also under a prompt by hand. The image settings always stay. */
export function clipReused(now: Recipe, clip: Render): Recipe {
  const { video, cast, scene, together } = parseRecipe(clip.recipe);
  return {
    ...now,
    mode: "video",
    video: { ...video, seed: clip.seed, count: 1 },
    ...(video.referenced || inUse({ ...now, mode: "video", video }).picture ? { cast, scene, together } : {}),
  };
}

/** An image's recipe as it goes into the editor: what the next clip is set to, and the album worked in, stay. A reference
 * of somebody who is not in it asks again whose it is: a first person has the same id in every recipe. */
export function imageReused(now: Recipe, image: Recipe): Recipe {
  const stays = (id: string | null) => {
    const [was, is] = [now, image].map((r) => r.cast.find((c) => c.id === id));
    return !!was && was.name === is?.name && was.savedId === is.savedId;
  };
  const refs = now.video.refs.map((x) => (stays(x.who) ? x : { ...x, who: null }));
  return { ...image, mode: "image", video: { ...now.video, refs }, album: now.album };
}

/** The next clip taking something from an image, a person to begin with; one it takes from already is there once. */
export const referring = (now: Recipe, image: string): Recipe => ({
  ...now,
  mode: "video",
  video: {
    ...withReferences(now.video, true),
    refs: now.video.refs.some((x) => x.image === image)
      ? now.video.refs
      : [...now.video.refs, reference(now, image)],
  },
});

/** That undone; what else was set since stays. */
export const unreferred = (now: Recipe, { mode, video }: Recipe): Recipe => ({
  ...now,
  mode,
  video: { ...withReferences(now.video, video.referenced), refs: video.refs },
});

/** The first person no image shows yet. */
const unshown = ({ cast, video }: Recipe) =>
  cast.find((c) => !c.face && !video.refs.some((x) => x.use === "person" && x.who === c.id));

/** A reference as it is added: of the first person nothing shows yet, and once everybody is shown, a place. */
export function reference(r: Recipe, image: string): Reference {
  const who = unshown(r);
  return { id: crypto.randomUUID(), image, use: who ? "person" : "place", who: who?.id ?? null, is: "" };
}

/** A reference put to another use. One of somebody needs whose it is: whom nothing shows yet, or the first person. */
export const reused = (r: Recipe, x: Reference, use: Reference["use"]): Reference => ({
  ...x,
  use,
  who: x.who ?? (ofSomebody(use) ? (unshown(r) ?? r.cast[0]).id : null),
});

/** The next clip started from an image: what was written by hand was for another. */
export const animated = (now: Recipe, start: string): Recipe => ({
  ...now,
  mode: "video",
  video: { ...withReferences(now.video, false), start, written: null },
});

/** Animate undone. What was written since stays, the order of the LoRAs too; the characters' LoRAs, which follow the
 * start image, come back with the place, strength and switch they had. */
export function unanimated(now: Recipe, before: Recipe): Recipe {
  const loras = now.video.loras.filter((l) => !l.from);
  let at = 0; // after the last one before it that is still there
  for (const l of before.video.loras) {
    const here = l.from ? -1 : loras.findIndex((x) => !x.from && x.name === l.name);
    if (l.from) loras.splice(at++, 0, l);
    else if (here !== -1) at = here + 1;
  }
  return {
    ...now,
    mode: before.mode,
    video: {
      ...withReferences(now.video, before.video.referenced),
      start: before.video.start,
      written: now.video.written ?? before.video.written,
      loras,
    },
  };
}
