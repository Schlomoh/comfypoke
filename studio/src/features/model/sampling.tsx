// Steps and CFG by hand; empty falls back to the model's defaults.
import { useAtomValue, useSetAtom } from "jotai";

import { useCatalog } from "@/data/queries";
import { typedNumber } from "@/domain/format";
import { resolve } from "@/domain/looks/catalog";
import { recipeAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Input, Labeled } from "@/ui/field";
import { Section } from "@/ui/section";

export function SamplingSection() {
  const recipe = useAtomValue(recipeAtom);
  const setRecipe = useSetAtom(recipeAtom);
  const { defaults } = resolve(recipe, useCatalog().catalog);
  return (
    <Section
      title="Sampling"
      tip="Steps and CFG for this model. Empty uses the model's default."
      right={
        (recipe.steps != null || recipe.cfg != null) && (
          <Button variant="text" onClick={() => setRecipe((r) => ({ ...r, steps: null, cfg: null }))}>
            reset
          </Button>
        )
      }
    >
      <div className="grid grid-cols-2 gap-2">
        <Labeled label="Steps">
          <Input
            mono
            inputMode="numeric"
            value={recipe.steps ?? ""}
            placeholder={String(defaults?.steps ?? "")}
            onChange={(e) => {
              const steps = typedNumber(e.target.value, true);
              setRecipe((r) => ({ ...r, steps }));
            }}
          />
        </Labeled>
        <Labeled label="CFG">
          <Input
            mono
            inputMode="decimal"
            value={recipe.cfg ?? ""}
            placeholder={String(defaults?.cfg ?? "")}
            onChange={(e) => {
              const cfg = typedNumber(e.target.value);
              setRecipe((r) => ({ ...r, cfg }));
            }}
          />
        </Labeled>
      </div>
    </Section>
  );
}
