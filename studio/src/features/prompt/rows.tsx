// A tab's body: the person's setup folded into one line (person-setup.tsx), then each row's phrases as chips; the
// scene's tab also holds what the people do together. A chip or "+ add" opens the row's sheet; the chip's card is
// brought into view there.
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { Fragment } from "react";

import { sayTogether, type Key } from "@/domain/people/cast";
import { frameOf, moveLabel, moveOf } from "@/domain/recipe/camera";
import { LANGUAGES, type Phrase } from "@/domain/recipe/recipe";
import { CLIP_ROWS, PERSON_ROWS, SCENE_ROWS, TOGETHER, type RowId } from "@/domain/recipe/rows";
import { spokenNames } from "@/domain/recipe/script";
import { valuesOf } from "@/domain/recipe/versions";
import { PersonSetup } from "@/features/prompt/person-setup";
import { openAtom } from "@/features/prompt/state";
import { recipeAtom } from "@/state/studio";
import { Chip, ChipRow } from "@/ui/chip";
import { Labeled, Select } from "@/ui/field";
import { Heading, Note } from "@/ui/text";

const text = (p: Phrase) => p.t;

function tone(p: Phrase) {
  if (!p.on) return "off";
  return p.versions.length ? "varied" : "plain";
}

/** A row's phrases as chips and "+ add"; also the Edit tab's Wearing row. */
export function Row({
  phrases,
  label,
  hint,
  onOpen,
  say = text,
}: {
  phrases: Phrase[];
  /** A chip's text, when it reads otherwise than the phrase. */
  say?: (p: Phrase) => string;
  label: string;
  hint: string;
  onOpen: (shown?: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Heading>{label}</Heading>
      <ChipRow>
        {phrases
          .filter((p) => p.t.trim())
          .map((p) => (
            <Chip key={p.id} tone={tone(p)} text="body" onClick={() => onOpen(p.id)}>
              <span className="min-w-0 break-words">{say(p)}</span>
              {p.on && valuesOf(p).length > 1 && (
                <span
                  className="bg-accent/15 px-1.5 font-mono text-[10.5px] text-accent no-underline"
                  title={`${valuesOf(p).length} versions: one render each`}
                >
                  {valuesOf(p).length}
                </span>
              )}
            </Chip>
          ))}
        <Chip tone="add" text="body" onClick={() => onOpen()}>
          + {phrases.length ? "add" : hint}
        </Chip>
      </ChipRow>
    </div>
  );
}

/** What of a row the camera's sheet is for, by its short names; the rest of the row stays in the row's own. */
function CameraRow({ of, phrases }: { of: "frame" | "move"; phrases: Phrase[] }) {
  const setOpen = useSetAtom(openAtom);
  return (
    <Row
      phrases={phrases}
      say={of === "move" ? (p) => moveLabel(p.t) : (p) => frameOf(p.t)?.label ?? p.t}
      label={of === "move" ? "Camera move" : "Camera"}
      hint={of === "move" ? "still, handheld, push in" : "selfie, distance, angle"}
      onOpen={() => setOpen({ kind: "camera", of })}
    />
  );
}
const isFrame = (p: Phrase) => !!frameOf(p.t);
const isMove = (p: Phrase) => !!moveOf(p.t);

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

/** What a clip adds to the picture: what moves, what is said and in which language, and what is heard. */
export function ClipRows({ onOpen }: { onOpen: (row: RowId, shown?: string) => void }) {
  const { video } = useAtomValue(recipeAtom);
  return (
    <section className="flex flex-col gap-3 border-b border-line px-4 py-3">
      {CLIP_ROWS.map((row) => (
        <Fragment key={row.id}>
          {row.id === "motion" && <CameraRow of="move" phrases={video.motion.filter(isMove)} />}
          <Row
            phrases={row.id === "motion" ? video.motion.filter((p) => !isMove(p)) : video[row.id]}
            label={row.label}
            hint={row.hint}
            onOpen={(shown) => onOpen(row.id, shown)}
          />
          {row.id === "speech" && video.speech.length > 0 && <Spoken />}
        </Fragment>
      ))}
    </section>
  );
}

type RowsProps = {
  tab: Key;
  onOpen: (row: RowId, shown?: string) => void;
  onTogether: (shown?: string) => void;
};

export function Rows({ tab, onOpen, onTogether }: RowsProps) {
  const recipe = useAtomValue(recipeAtom);
  const person = recipe.cast.find((c) => c.id === tab);
  const ids = new Set(recipe.cast.map((c) => c.id));
  const together = recipe.together.filter((i) => ids.has(i.from) && ids.has(i.to));
  const said = new Map(together.map((i) => [i.id, sayTogether(recipe, i)]));
  return (
    <section className="flex flex-col gap-3 border-b border-line px-4 py-3">
      {person && <PersonSetup person={person} />}
      {person
        ? PERSON_ROWS.map((row) => (
            <Row
              key={row.id}
              phrases={person[row.id]}
              label={row.label}
              hint={row.hint}
              onOpen={(shown) => onOpen(row.id, shown)}
            />
          ))
        : SCENE_ROWS.map((row) => (
            <Fragment key={row.id}>
              {row.id === "shot" && <CameraRow of="frame" phrases={recipe.scene.shot.filter(isFrame)} />}
              <Row
                phrases={
                  row.id === "shot" ? recipe.scene.shot.filter((p) => !isFrame(p)) : recipe.scene[row.id]
                }
                label={row.label}
                hint={row.hint}
                onOpen={(shown) => onOpen(row.id, shown)}
              />
            </Fragment>
          ))}
      {!person && recipe.cast.length > 1 && (
        <Row
          phrases={together}
          say={(p) => said.get(p.id) ?? p.t}
          label={TOGETHER.label}
          hint={TOGETHER.hint}
          onOpen={onTogether}
        />
      )}
    </section>
  );
}
