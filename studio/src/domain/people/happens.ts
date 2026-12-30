// What happens in a clip, as one list whatever part of the recipe says it: what everybody does, with each other too, and
// what moves. Each entry names the place it is kept, to be changed there.
import { CLIP, nameOf, sayTogether, type RowRef } from "@/domain/people/cast";
import { moveOf } from "@/domain/recipe/camera-move";
import { inUse, type Phrase, type Recipe } from "@/domain/recipe/recipe";

/** What the people who are there do together: one who left the cast has left an interaction behind. */
export function togetherIn(r: Recipe) {
  const ids = new Set(r.cast.map((c) => c.id));
  return r.together.filter((i) => ids.has(i.from) && ids.has(i.to));
}

type Happening = { phrase: Phrase; at: RowRef | "together"; said: string };

/** In the order the prompt says it. From an image only what moves is sent, so only that is here; how the camera moves is
 * the camera's. */
export function happeningsIn(r: Recipe): Happening[] {
  const motion = r.video.motion
    .filter((p) => !moveOf(p.t))
    .map((phrase) => ({ phrase, at: { key: CLIP, row: "motion" as const }, said: phrase.t }));
  if (!inUse(r).picture) return motion;
  const doing = r.cast.flatMap((c) =>
    c.doing.map((phrase) => ({
      phrase,
      at: { key: c.id, row: "doing" as const },
      said: `${nameOf(r, c.id)}: ${phrase.t}`,
    })),
  );
  const together = togetherIn(r).map((i) => ({
    phrase: i,
    at: "together" as const,
    said: sayTogether(r, i),
  }));
  return [...doing, ...together, ...motion];
}
