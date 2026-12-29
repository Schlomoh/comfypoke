// Putting settings back into the recipe being edited: a render's, for Reuse, and those Animate replaced, for its Undo.
import type { Render } from "@/domain/library/render";
import { parseRecipe } from "@/domain/parse";
import type { Recipe } from "@/domain/recipe/recipe";

/** The recipe with what a clip was made with. Only the rows it read come back: from an image, the people and the scene
 * written now stay; the image settings always do. */
export function clipReused(now: Recipe, clip: Render): Recipe {
  const { video, cast, scene, together } = parseRecipe(clip.recipe);
  return {
    ...now,
    mode: "video",
    video: { ...video, seed: clip.seed, count: 1 },
    ...(video.start ? {} : { cast, scene, together }),
  };
}

/** An image's recipe as it goes into the editor: what the next clip is set to, and the album worked in, stay. */
export const imageReused = (now: Recipe, image: Recipe): Recipe => ({
  ...image,
  mode: "image",
  video: now.video,
  album: now.album,
});

export const animated = (now: Recipe, start: string): Recipe => ({
  ...now,
  mode: "video",
  video: { ...now.video, start },
});

/** Animate undone. What was written since stays; the characters' LoRAs, which follow the start image, come back with the
 * place, strength and switch they had. */
export function unanimated(now: Recipe, before: Recipe): Recipe {
  const own = now.video.loras.filter((l) => !l.from);
  const back = before.video.loras.flatMap((l) => (l.from ? [l] : own.filter((o) => o.name === l.name)));
  const added = own.filter((o) => !back.includes(o));
  return {
    ...now,
    mode: before.mode,
    video: { ...now.video, start: before.video.start, loras: [...back, ...added] },
  };
}
