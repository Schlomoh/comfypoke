// A tab's body: the person's setup folded into one line (person-setup.tsx), then each row's phrases as chips; the
// scene's tab also holds what the people do together. A chip or "+ add" opens the row's sheet; the chip's card is
// brought into view there.
import { useAtomValue, useSetAtom } from "jotai";
import { Fragment, type ReactNode } from "react";

import { sayTogether, type Key } from "@/domain/people/cast";
import { togetherIn } from "@/domain/people/happens";
import { frameOf } from "@/domain/recipe/camera";
import type { Phrase } from "@/domain/recipe/recipe";
import { PERSON_ROWS, TOGETHER, type RowId } from "@/domain/recipe/rows";
import { valuesOf } from "@/domain/recipe/versions";
import { PersonSetup } from "@/features/prompt/person-setup";
import { PlacePicture } from "@/features/prompt/place-picture";
import { isFrame, useSceneLines } from "@/features/prompt/scene-lines";
import { openAtom } from "@/features/prompt/state";
import { recipeAtom } from "@/state/studio";
import { Chip, ChipRow } from "@/ui/chip";
import { Heading } from "@/ui/text";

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
  /** None where the section's own title says it. */
  label?: string;
  hint: string;
  onOpen: (shown?: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {label && <Heading>{label}</Heading>}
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

export type Line = {
  id: string;
  phrases: Phrase[];
  label: string;
  hint: string;
  say?: (p: Phrase) => string;
  onOpen: (shown?: string) => void;
  under?: ReactNode;
};
const filled = (l: Line) => l.phrases.some((p) => p.t.trim());

/** Rows with something in them as they are; the empty ones as one line of what else can be said. */
export function Lines({ lines }: { lines: Line[] }) {
  const empty = lines.filter((l) => !filled(l));
  return (
    <>
      {lines.filter(filled).map(({ id, under, ...row }) => (
        <Fragment key={id}>
          <Row {...row} />
          {under}
        </Fragment>
      ))}
      {empty.length > 0 && (
        <ChipRow>
          {empty.map((l) => (
            <Chip key={l.id} tone="quiet" text="body" title={l.hint} onClick={() => l.onOpen()}>
              + {l.label}
            </Chip>
          ))}
        </ChipRow>
      )}
    </>
  );
}

type RowsProps = {
  tab: Key;
  onOpen: (row: RowId, shown?: string) => void;
  onTogether: (shown?: string) => void;
};

export function Rows({ tab, onOpen, onTogether }: RowsProps) {
  const recipe = useAtomValue(recipeAtom);
  const setOpen = useSetAtom(openAtom);
  const person = recipe.cast.find((c) => c.id === tab);
  const together = togetherIn(recipe);
  const said = new Map(together.map((i) => [i.id, sayTogether(recipe, i)]));
  const camera: Line = {
    id: "camera",
    phrases: recipe.scene.shot.filter(isFrame),
    say: (p) => frameOf(p.t)?.label ?? p.t,
    label: "Camera",
    hint: "selfie, distance, angle, a look",
    onOpen: () => setOpen({ kind: "camera", of: "frame" }),
  };
  const ofScene = useSceneLines(onOpen).flatMap((l) => (l.id === "shot" ? [camera, l] : [l]));
  if (recipe.cast.length > 1)
    ofScene.push({ ...TOGETHER, phrases: together, say: (p) => said.get(p.id) ?? p.t, onOpen: onTogether });
  return (
    <section className="flex flex-col gap-3 border-b border-line px-4 py-3">
      {person ? <PersonSetup person={person} /> : <PlacePicture />}
      <Lines
        lines={
          person
            ? PERSON_ROWS.map((row) => ({
                ...row,
                phrases: person[row.id],
                onOpen: (shown?: string) => onOpen(row.id, shown),
              }))
            : ofScene
        }
      />
    </section>
  );
}
