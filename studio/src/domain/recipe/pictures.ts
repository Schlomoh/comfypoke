// What a render takes from pictures: the place it is set in, and a face photo, which is drawn in with the picture or put on after
// it by a head swap (graphs._pictured, graphs._headswap).
import type { Catalog } from "@/domain/looks/catalog";
import { faceFor, inPicture } from "@/domain/people/cast";
import { amongOthers, type Person, type Recipe } from "@/domain/recipe/recipe";

/** Whether the picture shows more than the one person: drawn in, nothing tells whose face a photo is. */
const several = (r: Recipe) => inPicture(r).length > 1 || amongOthers(r);

/** How a face photo gets in, in the words of its note, or null when it goes by what was picked. Set in a picture it is always
 * drawn in: a head swap takes the largest face, which can be that of somebody there already. */
export function howInstead(r: Recipe) {
  if (r.place) return "Set in a picture, the person is drawn in from the photo.";
  return several(r) && r.likeness === "drawn" ? "With several people in the picture it is swapped on." : null;
}

type Shown = {
  place?: string;
  drawn?: Person;
  swapped?: Person;
  blocked?: string; // why it cannot be made, in a few words
};

/** `family`: the model that draws the picture. `last`: the one that goes over it last, which a head swap runs on. */
export function picturesOf(
  r: Recipe,
  { pictures = [] }: Pick<Catalog, "pictures">,
  { family, last, swaps }: { family: string; last: string; swaps: readonly string[] },
): Shown {
  const takes = pictures.includes(family);
  const who = faceFor(r);
  if (takes && r.place) {
    if (!who) return { place: r.place };
    if (several(r))
      return { place: r.place, blocked: "with a face photo, one person at a time comes into a picture" };
    return { place: r.place, drawn: who };
  }
  if (who && takes && r.likeness === "drawn" && !several(r)) return { drawn: who };
  return who && swaps.includes(last) ? { swapped: who } : {};
}

/** How many pictures a render of a model that takes them is drawn from: each makes it slower. Also of a recipe as it is stored:
 * one from before there were pictures says nothing of them, and may have no people to look through either. */
export function picturesIn(r: Partial<Pick<Recipe, "place" | "likeness">> & object) {
  if (!r.place && r.likeness !== "drawn") return 0;
  const whole = r as Recipe;
  return Number(!!r.place) + Number(!!faceFor(whole) && !several(whole));
}
