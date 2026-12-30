// A person's setup, folded above their rows so the phrases come first: gender, face photo, their saved character's
// LoRAs, and where they stand when there is more than one. The folded line says what is set.
import { useAtom, useAtomValue, useSetAtom } from "jotai";

import { useSaved } from "@/data/db/saved";
import { useCatalog } from "@/data/queries";
import { resolve } from "@/domain/looks/catalog";
import { setGender, withPerson } from "@/domain/people/cast";
import { GENDERS } from "@/domain/presets/gender";
import { amongOthers, SIDES, type Depth, type Person } from "@/domain/recipe/recipe";
import { CharacterLoras } from "@/features/prompt/character-loras";
import { FaceRow } from "@/features/prompt/face-row";
import { setupOpenAtom } from "@/features/prompt/state";
import { recipeAtom } from "@/state/studio";
import { Disclosure } from "@/ui/disclosure";
import { Segmented, Toggles } from "@/ui/segmented";
import { Heading, Note } from "@/ui/text";

const DEPTHS: Depth[] = ["auto", "front", "back"];

function Placement({ person, others }: { person: Person; others: boolean }) {
  const setRecipe = useSetAtom(recipeAtom);
  const set = (change: (p: Person) => Person) => setRecipe((r) => withPerson(r, person.id, change));
  return (
    <div className="flex flex-col gap-1.5">
      <Heading>Side</Heading>
      <Toggles value={person.side} options={SIDES} onChange={(side) => set((p) => ({ ...p, side }))} />
      <Heading>Depth</Heading>
      <Segmented
        value={person.depth}
        options={DEPTHS.map((d) => ({ value: d, label: d }))}
        onChange={(depth) => set((p) => ({ ...p, depth }))}
      />
      <Note>
        {others && "With others in the picture, the side tells whose face a photo or the face pass is for."}
        {!others &&
          (person.side.length ? "Others can share the same spot." : "No side picked: placed anywhere.")}
      </Note>
    </div>
  );
}

function GenderPicker({ person }: { person: Person }) {
  const setRecipe = useSetAtom(recipeAtom);
  return (
    <Segmented
      value={person.gender}
      options={GENDERS.map((g) => ({ value: g, label: g }))}
      onChange={(g) => setRecipe((r) => setGender(r, person.id, g))}
    />
  );
}
/** "woman · face photo · 2 LoRAs · left": what the folded setup holds. */
function useSummary(person: Person) {
  const recipe = useAtomValue(recipeAtom);
  const family = resolve(recipe, useCatalog().catalog).family;
  const saved = useSaved().find((s) => s.id === person.savedId);
  const loras = (family && saved?.loras?.[family.id]?.length) || 0;
  const place = [...person.side, person.depth === "auto" ? "" : person.depth].filter(Boolean).join(" ");
  return [
    person.gender,
    person.face ? "face photo" : "no face photo",
    loras ? `${loras} LoRA${loras === 1 ? "" : "s"}` : "",
    recipe.cast.length > 1 || amongOthers(recipe) ? place || "placed anywhere" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** `face`: whether the face photo is in here, and not among the person's pictures (references.tsx). */
export function PersonSetup({ person, face = true }: { person: Person; face?: boolean }) {
  const recipe = useAtomValue(recipeAtom);
  const [open, setOpen] = useAtom(setupOpenAtom);
  return (
    <Disclosure summary={useSummary(person)} open={open} onToggle={setOpen}>
      <GenderPicker person={person} />
      {face && <FaceRow key={person.id} person={person} />}
      {person.savedId && <CharacterLoras person={person} />}
      {(recipe.cast.length > 1 || amongOthers(recipe)) && (
        <Placement person={person} others={amongOthers(recipe)} />
      )}
    </Disclosure>
  );
}
