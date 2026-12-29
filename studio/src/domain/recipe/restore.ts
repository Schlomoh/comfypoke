// Putting settings back into the recipe being edited: a render's, for Reuse, and those Animate replaced, for its Undo.
import type { Render } from "@/domain/library/render";
import { parseRecipe } from "@/domain/parse";
import { inUse, type Recipe } from "@/domain/recipe/recipe";

/** The recipe with what a clip was made with. Only the rows it read come back: from an image, the people and the scene
 * written now stay; the image settings always do. */
export function clipReused(now: Recipe, clip: Render): Recipe {
  const { video, cast, scene, together } = parseRecipe(clip.recipe);
  return {
    ...now,
    mode: "video",
    video: { ...video, seed: clip.seed, count: 1 },
    ...(inUse({ ...now, mode: "video", video }).picture ? { cast, scene, together } : {}),
  };
}

/** An image's recipe as it goes into the editor: what the next clip is set to, and the album worked in, stay. */
export const imageReused = (now: Recipe, image: Recipe): Recipe => ({
  ...image,
  mode: "image",
  video: now.video,
  album: now.album,
});

/** The next clip started from an image: what was written by hand was for another. */
export const animated = (now: Recipe, start: string): Recipe => ({
  ...now,
  mode: "video",
  video: { ...now.video, start, written: null },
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
      ...now.video,
      start: before.video.start,
      written: now.video.written ?? before.video.written,
      loras,
    },
  };
}
