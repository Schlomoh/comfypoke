// A recipe from before the sentences changed keeps its own, so that it still makes its picture; this offers the new ones.
import { useAtom } from "jotai";

import { recipeAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { notify } from "@/ui/notify";
import { Note } from "@/ui/text";

export function Wording() {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  if (recipe.wording === 2) return null;
  const change = () => {
    const next = { ...recipe, wording: 2 as const };
    setRecipe(next);
    // only of this recipe: a reused one that came in its place has the wording it was made with
    const run = () =>
      setRecipe((r) => (r.cast === next.cast && r.scene === next.scene ? { ...r, wording: 1 } : r));
    notify("The prompt has the new sentences", { action: { label: "Undo", run } });
  };
  return (
    <Note>
      Worded as when it was made, so it still gives the same picture. New recipes begin with the look and the
      framing.{" "}
      <Button variant="text" onClick={change} className="underline underline-offset-4">
        use the new wording
      </Button>
    </Note>
  );
}
