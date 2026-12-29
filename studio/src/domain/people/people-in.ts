// The saved characters a finished image shows, by id: those its recipe put in it, those an edit dressed or redrew,
// and those of the picture it was framed out of.
import type { Render } from "@/domain/library/render";
import { parseRecipe } from "@/domain/parse";
import { inPicture } from "@/domain/people/cast";

export function shownIn(r: Render): string[] {
  const made = r.recipe ? inPicture(parseRecipe(r.recipe)).map((p) => p.savedId) : [];
  const edited = [r.edit?.dress?.who, ...(r.edit?.people ?? []).map((p) => p.who)];
  return [...new Set([...made, ...edited, ...(r.shown ?? [])].filter((id) => !!id))] as string[];
}
