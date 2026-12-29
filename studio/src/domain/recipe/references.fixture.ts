// Clips from references, for the tests.
import { EMPTY, newPerson, phrase, type Recipe, type Reference } from "@/domain/recipe/recipe";

export const ref = (use: Reference["use"], over: Partial<Reference> = {}): Reference => ({
  id: use,
  image: `${use}.png`,
  use,
  who: use === "person" ? "mia" : null,
  is: "",
  ...over,
});
export const mia = { ...newPerson("Mia"), id: "mia", who: [phrase("in her thirties")] };
export const jen = { ...newPerson("Jen"), id: "jen", look: [phrase("short black hair")] };
export const clip = (
  refs: Reference[],
  over: Partial<Recipe> = {},
  video: Partial<Recipe["video"]> = {},
): Recipe => ({
  ...EMPTY,
  mode: "video",
  cast: [mia],
  ...over,
  video: { ...EMPTY.video, referenced: true, refs, ...video },
});
