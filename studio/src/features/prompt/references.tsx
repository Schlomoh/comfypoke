// The images a clip takes something from, each where it belongs: a person's with the person, the place's with the place. What
// each is for and words of one's own go with it. The face photos of the cast count by themselves (domain/recipe/references.ts).
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useState } from "react";

import { addFace, useFace } from "@/data/db/faces";
import { useObjectUrl, useThumb } from "@/data/db/renders";
import { useSpace } from "@/data/db/space";
import { useCatalog } from "@/data/queries";
import { withPerson } from "@/domain/people/cast";
import { inUse, USES, type Person, type Recipe, type Reference } from "@/domain/recipe/recipe";
import { ofSomebody, whose } from "@/domain/recipe/references";
import { refer, reference, reused } from "@/domain/recipe/restore";
import { FaceCrop } from "@/features/frame/face-crop";
import { FaceRow } from "@/features/prompt/face-row";
import { ImageSource } from "@/features/prompt/image-source";
import { recipeAtom, rendersAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Chip } from "@/ui/chip";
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
      <Note className="min-w-0 flex-1">{person.name}: the face photo, a picture by itself.</Note>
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
        onCut={async (cut) => {
          const face = await addFace(space, cut);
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

function useRefs() {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const max = useCatalog().catalog.video?.references?.max ?? 9;
  const { refs, referenced } = recipe.video;
  const change = (f: (refs: Reference[], r: Recipe) => Reference[]) =>
    setRecipe((r) => ({ ...r, video: { ...r.video, refs: f(r.video.refs, r) } }));
  return {
    recipe,
    refs,
    referenced,
    change,
    max,
    count: refs.length + recipe.cast.filter((c) => c.face).length,
  };
}

function Cards({ of }: { of: Reference[] }) {
  const { change } = useRefs();
  return of.map((x) => (
    <Card
      key={x.id}
      of={x}
      put={(to) => change((all) => all.map((y) => (y.id === x.id ? { ...y, ...to } : y)))}
      remove={() => change((all) => all.filter((y) => y.id !== x.id))}
    />
  ));
}

/** "+ picture", which opens the ways to one. */
function Add({ title, hint, make }: { title: string; hint: string; make: (image: string) => Reference }) {
  const { change, count, max } = useRefs();
  const [choosing, setChoosing] = useState(false);
  if (count >= max) return <Note>That is all {max} pictures a clip takes.</Note>;
  return (
    <>
      <Chip
        tone="add"
        text="body"
        className="self-start"
        aria-expanded={choosing}
        onClick={() => setChoosing(!choosing)}
      >
        + {hint}
      </Chip>
      {choosing && (
        <ImageSource
          title={title}
          onPick={(image) => {
            change((all) => [...all, make(image)]);
            setChoosing(false);
          }}
        />
      )}
    </>
  );
}

/** What shows a person in a clip from references: their face photo, and images of them or of what they wear. */
export function PersonPictures({ person }: { person: Person }) {
  const { recipe, refs } = useRefs();
  const theirs = refs.filter((x) => ofSomebody(x.use) && whose(recipe, x)?.id === person.id);
  const shown = !!person.face || theirs.some((x) => x.use === "person");
  return (
    <div className="flex flex-col gap-2">
      <FaceRow key={person.id} person={person} />
      <Heading>Pictures</Heading>
      <Cards of={theirs} />
      <Add
        title={`${person.name} from`}
        hint={shown ? "their outfit, or another of them" : "a picture of them"}
        make={(image) => ({ ...refer(image, shown ? "outfit" : "person"), who: person.id })}
      />
    </div>
  );
}

/** What shows the place, an object or the style. */
export function PlacePictures() {
  const { refs, referenced } = useRefs();
  if (!referenced) return null;
  const has = refs.some((x) => x.use === "place");
  return (
    <div className="flex flex-col gap-2">
      <Heading>Pictures</Heading>
      <Cards of={refs.filter((x) => !ofSomebody(x.use))} />
      <Add
        title="Take from"
        hint={has ? "an object, the style, more of the place" : "a picture of the place"}
        make={(image) => refer(image, has ? "object" : "place")}
      />
    </div>
  );
}

/** Every picture that is sent, while the prompt is written by hand and the people and the place are put away. */
function AllPictures() {
  const { recipe, refs, count, max } = useRefs();
  return (
    <>
      <Note>
        The clip is a new shot with what these pictures show, {count} of {max} so far.
      </Note>
      {recipe.cast
        .filter((c) => c.face)
        .map((c) => (
          <Face key={c.id} person={c} />
        ))}
      <Cards of={refs} />
      <Add title="Take from" hint="a picture" make={(image) => reference(recipe, image)} />
    </>
  );
}

/** Under "Starts from": how many there are, and those that keep the clip from being made, wherever they belong: nobody's by
 * now, or of an image that was deleted. */
export function References() {
  const { recipe, refs, count, max } = useRefs();
  const renders = useAtomValue(rendersAtom);
  const lost = refs.filter((x) => ofSomebody(x.use) && !whose(recipe, x));
  const gone = renders ? refs.filter((x) => !lost.includes(x) && !renders.some((r) => r.id === x.image)) : [];
  if (!inUse(recipe).rows) return <AllPictures />;
  return (
    <>
      <Note>
        The clip is a new shot with what your pictures show, {count} of {max} so far. Add them below: at each
        person, and under Place & look.
      </Note>
      {lost.length > 0 && <Note tone="warn">Whose are these?</Note>}
      <Cards of={[...lost, ...gone]} />
      <Note>
        A face holds best in medium shots and closer. In a wide shot it is too small for the model to draw.
      </Note>
    </>
  );
}
