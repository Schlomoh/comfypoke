// The images a clip takes something from, under "Starts from": what each is for, whose, and words of one's own. The face
// photos of the cast count by themselves and are listed with them (domain/recipe/references.ts).
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useState } from "react";

import { addFace, useFace } from "@/data/db/faces";
import { useObjectUrl, useThumb } from "@/data/db/renders";
import { useSpace } from "@/data/db/space";
import { useCatalog } from "@/data/queries";
import { withPerson } from "@/domain/people/cast";
import { USES, type Person, type Reference } from "@/domain/recipe/recipe";
import { ofSomebody, whose } from "@/domain/recipe/references";
import { reference, reused } from "@/domain/recipe/restore";
import { FaceCrop } from "@/features/frame/face-crop";
import { ImageSource } from "@/features/prompt/image-source";
import { recipeAtom, rendersAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Input, Select } from "@/ui/field";
import { Heading, Note } from "@/ui/text";

const HINT: Record<Reference["use"], string> = {
  person: "with freckles",
  outfit: "a red raincoat",
  place: "an old bookshop",
  object: "a brass telescope",
  style: "watercolor",
};

const Tile = ({ url }: { url?: string }) => (
  <div className="size-16 shrink-0 border border-line bg-panel">
    {url && <img src={url} alt="" className="size-full object-cover" />}
  </div>
);

function Face({ person }: { person: Person }) {
  const url = useObjectUrl(useFace(person.face));
  return (
    <div className="flex items-center gap-3">
      <Tile url={url} />
      <Note className="min-w-0 flex-1">
        {person.name}: the face photo, a reference by itself. It is changed at the person, under Face.
      </Note>
    </div>
  );
}

/** A reference of a person with no face photo yet becomes one: their face alone, which counts by itself. */
function FaceOnly({ of, owner }: { of: Reference; owner: Person }) {
  const space = useSpace();
  const setRecipe = useSetAtom(recipeAtom);
  const [open, setOpen] = useState(false);
  const [from] = useState({ render: of.image });
  return (
    <>
      <Button onClick={() => setOpen(true)} title={`Cut the face out, as ${owner.name}'s face photo`}>
        Only the face
      </Button>
      <FaceCrop
        from={open ? from : null}
        onClose={() => setOpen(false)}
        onCut={async (photo, frame) => {
          const face = await addFace(space, photo, frame);
          setRecipe((r) => {
            const next = withPerson(r, owner.id, (p) => ({ ...p, face }));
            return { ...next, video: { ...next.video, refs: next.video.refs.filter((x) => x.id !== of.id) } };
          });
        }}
      />
    </>
  );
}

type CardProps = { of: Reference; put: (change: Partial<Reference>) => void; remove: () => void };

function Card({ of, put, remove }: CardProps) {
  const recipe = useAtomValue(recipeAtom);
  const renders = useAtomValue(rendersAtom);
  const url = useThumb(of.image);
  const gone = renders && !renders.some((r) => r.id === of.image);
  const owner = whose(recipe, of);
  return (
    <div className="flex items-start gap-3">
      <Tile url={gone ? undefined : url} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {gone && <Note tone="warn">This image was deleted.</Note>}
        <div className="flex gap-1.5">
          <Select
            aria-label="What it gives the clip"
            value={of.use}
            onChange={(e) => {
              const use = USES.find((u) => u.value === e.target.value)?.value;
              if (use) put(reused(recipe, of, use));
            }}
          >
            {USES.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </Select>
          {ofSomebody(of.use) && (recipe.cast.length > 1 || !owner) && (
            <Select
              aria-label={of.use === "person" ? "Who it shows" : "Who wears it"}
              value={owner?.id ?? ""}
              onChange={(e) => put({ who: e.target.value })}
            >
              {!owner && <option value="">Whose?</option>}
              {recipe.cast.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </div>
        <Input
          value={of.is}
          placeholder={HINT[of.use]}
          aria-label="What it shows, in your words"
          onChange={(e) => put({ is: e.target.value })}
        />
        {of.use === "person" && owner && !owner.face && !gone && <FaceOnly of={of} owner={owner} />}
      </div>
      <Button variant="icon" size="square" onClick={remove} aria-label="Take this reference out">
        ×
      </Button>
    </div>
  );
}

export function References() {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const { refs } = recipe.video;
  const max = useCatalog().catalog.video?.references?.max ?? 9;
  const change = (f: (refs: Reference[]) => Reference[]) =>
    setRecipe((r) => ({ ...r, video: { ...r.video, refs: f(r.video.refs) } }));
  const faces = recipe.cast.filter((c) => c.face);
  const count = faces.length + refs.length;
  return (
    <>
      <Note>
        The clip is a new shot with what these images show. Say the rest in the rows below, as from words.
      </Note>
      {faces.map((c) => (
        <Face key={c.id} person={c} />
      ))}
      {refs.map((x) => (
        <Card
          key={x.id}
          of={x}
          put={(to) => change((all) => all.map((y) => (y.id === x.id ? { ...y, ...to } : y)))}
          remove={() => change((all) => all.filter((y) => y.id !== x.id))}
        />
      ))}
      <Heading>
        Add · {count} of {max}
      </Heading>
      {count < max && (
        <ImageSource
          title="Take from"
          onPick={(id) =>
            setRecipe((r) => ({ ...r, video: { ...r.video, refs: [...r.video.refs, reference(r, id)] } }))
          }
        />
      )}
      <Note>
        A face holds best in medium shots and closer. In a wide shot it is too small for the model to draw.
      </Note>
    </>
  );
}
