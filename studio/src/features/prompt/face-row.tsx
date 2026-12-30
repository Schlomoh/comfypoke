// A person's face photo, cut out of any picture: they are drawn from it (graphs._pictured), or a head swap puts it on them
// after each render (graphs._headswap), while the rows decide the rest. It is stored sealed on this device and sent only with a render.
import { useAtomValue, useSetAtom } from "jotai";
import { useState } from "react";

import { FACE_FAMILIES } from "@/data/api";
import { addFace, dropFace, loadFace, useFace } from "@/data/db/faces";
import { useObjectUrl } from "@/data/db/renders";
import { useSaved } from "@/data/db/saved";
import { useSpace } from "@/data/db/space";
import { useCatalog } from "@/data/queries";
import { errorText } from "@/domain/format";
import { resolve } from "@/domain/looks/catalog";
import { faceFor, withPerson } from "@/domain/people/cast";
import { howInstead } from "@/domain/recipe/pictures";
import { inUse, type Person, type Recipe } from "@/domain/recipe/recipe";
import { FaceCrop, type FaceSource } from "@/features/frame/face-crop";
import { ImageSource } from "@/features/prompt/image-source";
import { recipeAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Chip, ChipRow } from "@/ui/chip";
import { notify } from "@/ui/notify";
import { Segmented } from "@/ui/segmented";
import { Heading, Note } from "@/ui/text";

function note(person: Person, recipe: Recipe, family: string | undefined) {
  const used = faceFor(recipe);
  if (inUse(recipe).clip) {
    if (recipe.video.referenced)
      return person.face
        ? "A reference of the clip, by itself."
        : "With a face photo, the clip shows this face. Or add a picture of them below.";
    return (
      person.face &&
      "A clip from words leaves it out. Make a picture with it, and use that as the start frame."
    );
  }
  if (family && !FACE_FAMILIES.includes(family))
    return "Face photos work with Krea 2 only; this model leaves it out.";
  if (person.face && used && used.id !== person.id)
    return `One face per render: ${used.name}'s is the one used.`;
  if (!person.face)
    return "A clear, front-facing face works best, cut out of any picture. It stays on this device, encrypted.";
  return null;
}

const LIKENESS = [
  { value: "drawn", label: "Drawn in" },
  { value: "swap", label: "Swapped on" },
] as const;

const drawnNote = (r: Recipe) => {
  const clothes = "Clothes in the photo come along: crop to the face to leave them out.";
  const instead = howInstead(r);
  if (instead) return r.place ? `${instead} ${clothes}` : instead;
  return r.likeness === "drawn"
    ? `The person is drawn from the photo, in the light of the scene. ${clothes}`
    : "The head is put on after the picture is drawn, and the rest stays.";
};

export function FaceRow({ person }: { person: Person }) {
  const space = useSpace();
  const recipe = useAtomValue(recipeAtom);
  const setRecipe = useSetAtom(recipeAtom);
  const { catalog } = useCatalog();
  const saved = useSaved();
  // what else points at a photo: it is deleted once nothing does, a face is not something to leave lying around
  const others = () => [
    ...saved.map((s) => s.face),
    ...recipe.cast.filter((c) => c.id !== person.id).map((c) => c.face),
  ];
  const [choosing, setChoosing] = useState(false);
  const [from, setFrom] = useState<FaceSource | null>(null);
  const url = useObjectUrl(useFace(person.face));
  const set = (face: string | null) => setRecipe((r) => withPerson(r, person.id, (p) => ({ ...p, face })));

  const keep = async (cut: Blob) => {
    const was = person.face;
    set(await addFace(space, cut));
    setChoosing(false);
    if (was) await dropFace(was, others());
  };
  const again = (face: string) =>
    loadFace(space, face).then(
      (photo) => setFrom({ photo }),
      (e: unknown) => notify(errorText(e), { bad: true }),
    );
  const remove = async () => {
    const was = person.face;
    if (!was) return;
    set(null);
    const restore = await dropFace(was, others());
    notify(`Removed ${person.name}'s face photo`, {
      action: {
        label: "Undo",
        run: () => {
          restore();
          set(was);
        },
      },
    });
  };
  const family = resolve(recipe, catalog).family?.id;
  const drawable = !inUse(recipe).clip && !!family && !!catalog.pictures?.includes(family);
  const text = note(person, recipe, family) ?? (drawable ? drawnNote(recipe) : null);

  return (
    <div className="flex flex-col gap-1.5">
      <Heading>Face</Heading>
      <ChipRow>
        {person.face ? (
          <>
            {url ? (
              <img
                src={url}
                alt={`${person.name}'s face`}
                className="size-14 border border-line object-cover"
              />
            ) : (
              <span className="size-14 border border-line bg-panel" />
            )}
            <Button onClick={() => setChoosing(!choosing)} aria-expanded={choosing}>
              Change
            </Button>
            <Button onClick={() => person.face && void again(person.face)} title="Keep a part of it only">
              Crop
            </Button>
            <Button variant="quiet" onClick={() => void remove()}>
              Remove
            </Button>
          </>
        ) : (
          <Chip tone="drop" text="body" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
            + face photo
          </Chip>
        )}
      </ChipRow>
      {choosing && (
        <ImageSource
          title={`${person.name}'s face from`}
          onPick={(render) => setFrom({ render })}
          onPhoto={(photo) => setFrom({ photo })}
        />
      )}
      {drawable && person.face && !recipe.place && (
        <Segmented
          value={recipe.likeness}
          options={LIKENESS}
          onChange={(likeness) => setRecipe((r) => ({ ...r, likeness }))}
          title="How the photo gets into the picture"
        />
      )}
      <FaceCrop from={from} onCut={keep} onClose={() => setFrom(null)} />
      {text && <Note>{text}</Note>}
    </div>
  );
}
