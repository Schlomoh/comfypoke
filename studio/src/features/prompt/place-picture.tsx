// The picture a render is set in (graphs._pictured): it keeps the place, and the rows say who is there and what they do.
import { useAtom, useAtomValue } from "jotai";

import { useCatalog } from "@/data/queries";
import { resolve } from "@/domain/looks/catalog";
import { Picked } from "@/features/prompt/picked";
import { placeAtom, recipeAtom, rendersAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Heading, Note } from "@/ui/text";

export function PlacePicture() {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const renders = useAtomValue(rendersAtom);
  const state = useAtomValue(placeAtom);
  const { catalog } = useCatalog();
  const family = resolve(recipe, catalog).family?.id;
  if (!catalog.pictures) return null;
  const put = (place: string | null) => setRecipe((r) => ({ ...r, place }));
  const label = "Set in a picture";
  if (state !== "none")
    return (
      <div className="flex flex-col gap-1.5">
        <Heading>{label}</Heading>
        <div className="flex items-center gap-3">
          <Note tone={state === "gone" ? "warn" : undefined} className="min-w-0 flex-1">
            {state === "gone" ? "The picture was deleted." : "It is still being made."}
          </Note>
          <Button onClick={() => put(null)}>Without it</Button>
        </div>
      </div>
    );
  return (
    <>
      <Picked
        label={label}
        picked={renders?.find((r) => r.id === recipe.place)}
        note="The place, and who is in it already, stay as they are. Say who comes in, where they are and what they do."
        onPick={put}
      />
      {recipe.place && family && !catalog.pictures.includes(family) && (
        <Note tone="warn">This works with Krea 2 only; this model leaves it out.</Note>
      )}
    </>
  );
}
