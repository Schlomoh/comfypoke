// What a render takes from pictures: the place it is set in, and a face photo, which is drawn in with the picture or put on after
// it by a head swap (graphs._pictured, graphs._headswap).
import type { Catalog } from "@/domain/looks/catalog";
import { faceFor, inPicture } from "@/domain/people/cast";
import { amongOthers, type Person, type Recipe } from "@/domain/recipe/recipe";

/** Why a face photo is swapped on although it was to be drawn in, or null. Drawn in, nothing tells whose face it is. */
export const notDrawn = (r: Recipe) =>
  inPicture(r).length > 1 || amongOthers(r) ? "With several people in the picture it is swapped on." : null;

/** `family`: the model that draws the picture. `last`: the one that goes over it last, which a head swap runs on. */
export function picturesOf(
  r: Recipe,
  { pictures = [] }: Pick<Catalog, "pictures">,
  { family, last, swaps }: { family: string; last: string; swaps: readonly string[] },
): { place?: string; drawn?: Person; swapped?: Person } {
  const takes = pictures.includes(family);
  const who = faceFor(r);
  const place = takes && r.place ? { place: r.place } : {};
  if (who && takes && r.likeness === "drawn" && !notDrawn(r)) return { ...place, drawn: who };
  return who && swaps.includes(last) ? { ...place, swapped: who } : place;
}
