// The rows of a clip, each thing in one place whatever part of the recipe it is kept in: what happens, the camera, and what
// is heard. A chip opens the sheet of the row it is from.
import { useAtom, useAtomValue, useSetAtom } from "jotai";

import { CLIP, type RowRef } from "@/domain/people/cast";
import { happeningsIn, togetherIn } from "@/domain/people/happens";
import { frameOf } from "@/domain/recipe/camera";
import { moveLabel, moveOf } from "@/domain/recipe/camera-move";
import { inUse, LANGUAGES, type Phrase } from "@/domain/recipe/recipe";
import { CLIP_ROWS, TOGETHER } from "@/domain/recipe/rows";
import { spokenNames } from "@/domain/recipe/script";
import { Lines, Row } from "@/features/prompt/rows";
import { isFrame } from "@/features/prompt/scene-lines";
import { Shots } from "@/features/prompt/shots";
import { openAtom } from "@/features/prompt/state";
import { recipeAtom } from "@/state/studio";
import { Chip, ChipRow } from "@/ui/chip";
import { Labeled, Select } from "@/ui/field";
import { Section } from "@/ui/section";
import { Note } from "@/ui/text";

type Open = (at: RowRef, shown?: string) => void;
type Together = (shown?: string) => void;

/** What moves and what everybody does, then what it cuts to. "+ add" goes into Motion, which can say either. */
export function Happens({ onOpen, onTogether }: { onOpen: Open; onTogether: Together }) {
  const recipe = useAtomValue(recipeAtom);
  const { picture } = inUse(recipe);
  const all = happeningsIn(recipe);
  const of = (p: Phrase) => all.find((h) => h.phrase === p);
  const open = (shown?: string) => {
    const at = all.find((h) => h.phrase.id === shown)?.at;
    if (at === "together") onTogether(shown);
    else onOpen(at ?? { key: CLIP, row: "motion" }, shown);
  };
  return (
    <>
      <section className="flex flex-col gap-3 border-b border-line px-4 py-3">
        <Row
          label={picture ? undefined : "What happens"}
          hint="what moves, what they do"
          phrases={all.map((h) => h.phrase)}
          say={(p) => of(p)?.said ?? p.t}
          onOpen={open}
        />
        {picture && (
          <ChipRow>
            {recipe.cast
              .filter((c) => !c.doing.some((p) => p.t.trim()))
              .map((c) => (
                <Chip
                  key={c.id}
                  tone="quiet"
                  text="body"
                  title="pose, expression"
                  onClick={() => onOpen({ key: c.id, row: "doing" })}
                >
                  + what {c.name} does
                </Chip>
              ))}
            {recipe.cast.length > 1 && togetherIn(recipe).length === 0 && (
              <Chip tone="quiet" text="body" title={TOGETHER.hint} onClick={() => onTogether()}>
                + {TOGETHER.label}
              </Chip>
            )}
          </ChipRow>
        )}
      </section>
      <Shots />
    </>
  );
}

/** How the picture is framed and how the camera moves, in one sheet; from an image, whose framing it has, the move alone. */
export function ClipCamera() {
  const recipe = useAtomValue(recipeAtom);
  const setOpen = useSetAtom(openAtom);
  const { picture } = inUse(recipe);
  const moves = recipe.video.motion.filter((p) => moveOf(p.t));
  return (
    <section className="flex flex-col gap-3 border-b border-line px-4 py-3">
      <Row
        label="Camera"
        hint={picture ? "distance, angle, how it moves" : "still, handheld, push in"}
        phrases={picture ? [...recipe.scene.shot.filter(isFrame), ...moves] : moves}
        say={(p) => frameOf(p.t)?.label ?? moveLabel(p.t)}
        onOpen={() => setOpen({ kind: "camera", of: picture ? "both" : "move" })}
      />
    </section>
  );
}

/** Under the lines of speech: their language, and a word when one would speak a name out loud. */
function Spoken() {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const names = spokenNames(recipe);
  return (
    <>
      {names.length > 0 && (
        <Note tone="warn">
          “{names.join("”, “")}” will be spoken. To say who speaks, describe them as the clip shows them: “the
          woman: …”, “she, softly: …”.
        </Note>
      )}
      <Labeled label="Spoken in">
        <Select
          value={recipe.video.language}
          onChange={(e) => {
            const language = e.target.value;
            setRecipe((r) => ({ ...r, video: { ...r.video, language } }));
          }}
        >
          {LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </Select>
      </Labeled>
    </>
  );
}

export function Heard({ onOpen }: { onOpen: Open }) {
  const { video } = useAtomValue(recipeAtom);
  const lines = CLIP_ROWS.filter((row) => row.id !== "motion").map((row) => ({
    ...row,
    phrases: video[row.id],
    onOpen: (shown?: string) => onOpen({ key: CLIP, row: row.id }, shown),
    under: row.id === "speech" && <Spoken />,
  }));
  return (
    <Section title="What is heard">
      <Lines lines={lines} />
    </Section>
  );
}
