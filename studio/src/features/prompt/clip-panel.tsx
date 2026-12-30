// The prompt in Video mode, one list read as the clip runs: what it starts from, what happens, who is there, where, how it is
// filmed and what is heard. Each thing is asked for once; the recipe keeps it where an image's prompt has it too.
import { useAtomValue, useSetAtom } from "jotai";

import type { RowRef } from "@/domain/people/cast";
import { inUse, type Person } from "@/domain/recipe/recipe";
import { PERSON_ROWS } from "@/domain/recipe/rows";
import { CastTabs, Marks } from "@/features/prompt/cast-tabs";
import { ClipPrompt } from "@/features/prompt/clip-prompt";
import { ClipCamera, Happens, Heard } from "@/features/prompt/clip-rows";
import { PersonSetup } from "@/features/prompt/person-setup";
import { PersonPictures, PlacePictures } from "@/features/prompt/references";
import { Lines } from "@/features/prompt/rows";
import { SceneBox } from "@/features/prompt/scene-box";
import { useSceneLines } from "@/features/prompt/scene-lines";
import { StartsFrom } from "@/features/prompt/starts-from";
import { castTabAtom, openAtom } from "@/features/prompt/state";
import { recipeAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Section } from "@/ui/section";
import { Note } from "@/ui/text";

type Open = (at: RowRef, shown?: string) => void;

/** Who they are and what shows them. What they do is under What happens. */
function Who({ person, onOpen }: { person: Person; onOpen: Open }) {
  const { referenced } = useAtomValue(recipeAtom).video;
  const lines = PERSON_ROWS.filter((row) => row.id !== "doing").map((row) => ({
    ...row,
    phrases: person[row.id],
    onOpen: (shown?: string) => onOpen({ key: person.id, row: row.id }, shown),
  }));
  return (
    <section className="flex flex-col gap-3 border-b border-line px-4 py-3">
      <PersonSetup person={person} face={!referenced} />
      {referenced && <PersonPictures person={person} />}
      <Lines lines={lines} />
    </section>
  );
}

function Place({ onOpen }: { onOpen: Open }) {
  const setOpen = useSetAtom(openAtom);
  const { scene } = useAtomValue(recipeAtom);
  const lines = useSceneLines((row, shown) => onOpen({ key: "scene", row }, shown));
  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          Place & look
          <Marks id="scene" name="Scene" owner={scene} />
        </span>
      }
      right={
        <Button
          variant="icon"
          size="square"
          onClick={() => setOpen({ kind: "link", key: "scene" })}
          aria-label="Scene: name, save, use a saved one"
        >
          ⋯
        </Button>
      }
    >
      <PlacePictures />
      <Lines lines={lines} />
    </Section>
  );
}

type Props = {
  onOpen: Open;
  onTogether: (shown?: string) => void;
  onAdd: () => void;
};

export function ClipPanel({ onOpen, onTogether, onAdd }: Props) {
  const recipe = useAtomValue(recipeAtom);
  const tab = useAtomValue(castTabAtom);
  const setTab = useSetAtom(castTabAtom);
  const setOpen = useSetAtom(openAtom);
  const { rows, picture } = inUse(recipe);
  const person = recipe.cast.find((c) => c.id === tab) ?? recipe.cast[0];
  return (
    <div>
      <StartsFrom />
      {picture && <SceneBox title="What happens, in your words" />}
      {rows && <Happens onOpen={onOpen} onTogether={onTogether} />}
      {picture && (
        // of its own, so that the tabs stay in sight over the person's rows and no further
        <div>
          <CastTabs
            active={person.id}
            onTab={(k) => (k === person.id ? setOpen({ kind: "link", key: k }) : setTab(k))}
            onMenu={() => setOpen({ kind: "link", key: person.id })}
            onAdd={onAdd}
            scene={false}
          />
          <Who key={person.id} person={person} onOpen={onOpen} />
        </div>
      )}
      {picture && <Place onOpen={onOpen} />}
      {rows && <ClipCamera />}
      {rows && <Heard onOpen={onOpen} />}
      {rows && !picture && (
        <Note className="border-b border-line px-4 py-3">
          The image already shows the people and the scene, so their rows are put away. They come back in
          Image mode, or when the clip starts from words.
        </Note>
      )}
      <ClipPrompt />
    </div>
  );
}
