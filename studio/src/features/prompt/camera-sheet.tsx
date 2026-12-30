// The camera as one choice a group, or several to compare, a render each: of the picture (Shot's phrases), or of how a
// clip's camera moves (Motion's).
import { useAtom, useAtomValue } from "jotai";
import { useState } from "react";

import { duration } from "@/domain/format";
import { CLIP, phrasesOf, rowLens, type RowRef } from "@/domain/people/cast";
import { summary } from "@/domain/recipe/batch";
import {
  compareFrame,
  comparingFrame,
  FRAME,
  frameAsBefore,
  framesIn,
  lookOf,
  LOOKS,
  oneFrame,
  pickFrame,
  putLook,
  type CameraGroup,
} from "@/domain/recipe/camera";
import {
  compareMove,
  comparingMove,
  MOVES,
  movesIn,
  oneMove,
  pickMove,
  setMove,
  SIZES,
  SPEEDS,
  moveAsBefore,
} from "@/domain/recipe/camera-move";
import type { Phrase } from "@/domain/recipe/recipe";
import { openAtom } from "@/features/prompt/state";
import { useGenerate } from "@/state/generate";
import { useGenerateClip } from "@/state/generate-clip";
import { recipeAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Chip, ChipRow } from "@/ui/chip";
import { useWide } from "@/ui/media";
import { Sheet } from "@/ui/modal";
import { notify } from "@/ui/notify";
import { Pane } from "@/ui/pane";
import { Segmented } from "@/ui/segmented";
import { Heading, Note } from "@/ui/text";

const FRAME_AT: RowRef = { key: "scene", row: "shot" };
const MOVE_AT: RowRef = { key: CLIP, row: "motion" };
type Props = { phrases: Phrase[]; edit: (change: (ps: Phrase[]) => Phrase[]) => void };

/** Beside a group's name once something is picked: taps add to it from then on, until it is one again. */
function Compare({ on, start, stop }: { on: boolean; start: () => void; stop: () => void }) {
  return (
    <Button
      variant="text"
      size="inline"
      aria-pressed={on}
      onClick={on ? stop : start}
      title={on ? "Keep the first one only" : "Pick several: one render each"}
    >
      {on ? "one only" : "+ compare"}
    </Button>
  );
}

function Group({ g, phrases, edit }: Props & { g: CameraGroup }) {
  const [asked, setAsked] = useState(false);
  const picked = framesIn(phrases, g);
  // two phrases of a group that are both on are taken in and out like versions too
  const several = comparingFrame(phrases, g);
  const comparing = several || (asked && picked.length > 0);
  const stop = () => {
    setAsked(false);
    if (!several) return;
    edit((ps) => oneFrame(ps, g));
    notify(`${g.name}: only “${picked[0].label}” now`, {
      action: { label: "Undo", run: () => edit((ps) => frameAsBefore(ps, phrases, g)) },
    });
  };
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex min-h-6 items-center justify-between">
        <Heading>{g.name}</Heading>
        {picked.length > 0 && <Compare on={comparing} start={() => setAsked(true)} stop={stop} />}
      </div>
      <ChipRow>
        {g.choices.map((c) => (
          <Chip
            key={c.label}
            tone={picked.includes(c) ? "picked" : "quiet"}
            aria-pressed={picked.includes(c)}
            title={c.text}
            onClick={() => edit((ps) => (comparing ? compareFrame : pickFrame)(ps, g, c))}
          >
            {c.label}
          </Chip>
        ))}
      </ChipRow>
    </section>
  );
}

/** What Generate would send now: every choice more in a group multiplies it. */
function Total({ said }: { said: string }) {
  const { mode } = useAtomValue(recipeAtom);
  const [image, clip] = [useGenerate(), useGenerateClip()];
  const g = mode === "video" ? clip : image;
  const cost = g.cost == null ? "" : ` · $${g.cost.toFixed(2)}`;
  return (
    <Note tone="warn">
      {said}
      {g.seconds != null && `, about ${duration(g.seconds)}${cost}`}
      {g.blocked && `. ${g.blocked}`}
    </Note>
  );
}

/** Above the single choices: several at once, with the style and, where it is part of the look, the light. */
function Looks() {
  const [{ scene }, setRecipe] = useAtom(recipeAtom);
  const now = lookOf(scene);
  return (
    <section className="flex flex-col gap-1.5">
      <Heading>Look</Heading>
      <ChipRow>
        {LOOKS.map((l) => (
          <Chip
            key={l.label}
            tone={l === now ? "picked" : "quiet"}
            aria-pressed={l === now}
            title={[l.style, l.light].filter(Boolean).join(", ")}
            onClick={() => setRecipe((r) => ({ ...r, scene: { ...r.scene, ...putLook(r.scene, l) } }))}
          >
            {l.label}
          </Chip>
        ))}
      </ChipRow>
    </section>
  );
}

function Moves({ phrases, edit }: Props) {
  const [asked, setAsked] = useState(false);
  const picked = movesIn(phrases);
  const sized = picked.find((m) => !MOVES.find((x) => x.verb === m.verb)?.still);
  const several = comparingMove(phrases);
  const comparing = several || (asked && picked.length > 0);
  const stop = () => {
    setAsked(false);
    if (!several) return;
    edit(oneMove);
    notify("Only the first move now", {
      action: { label: "Undo", run: () => edit((ps) => moveAsBefore(ps, phrases)) },
    });
  };
  const has = (verb: string) => picked.some((m) => m.verb === verb);
  return (
    <>
      <div className="flex min-h-6 items-center justify-between">
        <Heading>Move</Heading>
        {picked.length > 0 && <Compare on={comparing} start={() => setAsked(true)} stop={stop} />}
      </div>
      <ChipRow>
        {MOVES.map((m) => (
          <Chip
            key={m.verb}
            tone={has(m.verb) ? "picked" : "quiet"}
            aria-pressed={has(m.verb)}
            title={`the camera ${m.verb}`}
            onClick={() => edit((ps) => (comparing ? compareMove : pickMove)(ps, m.verb))}
          >
            {m.label}
          </Chip>
        ))}
      </ChipRow>
      {sized && (
        <>
          <Heading>How far</Heading>
          <Segmented
            value={sized.size}
            options={SIZES.map((s) => ({ value: s, label: s }))}
            onChange={(size) => edit((ps) => setMove(ps, { size }))}
          />
          <Heading>How fast</Heading>
          <Segmented
            value={sized.speed}
            options={SPEEDS.map((s) => ({ value: s, label: s }))}
            onChange={(speed) => edit((ps) => setMove(ps, { speed }))}
          />
        </>
      )}
      <Note>{comparing ? "One clip each." : "One move a shot holds best."}</Note>
    </>
  );
}

export function CameraSheet() {
  const [open, setOpen] = useAtom(openAtom);
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const Shell = useWide() ? Pane : Sheet; // on a desktop, in the editor's column beside the image
  const of = open?.kind === "camera" ? open.of : null;
  const [frame, move] = [of === "frame" || of === "both", of === "move" || of === "both"];
  const said = of && summary(recipe); // in the footer, in sight while tapping
  const on = (at: RowRef): Props => ({
    phrases: phrasesOf(recipe, at),
    edit: (change) => setRecipe((r) => rowLens(at).edit(r, change)),
  });
  return (
    <Shell
      open={!!of}
      onClose={() => setOpen(null)}
      title={of === "move" ? "Camera move" : "Camera"}
      footer={said && <Total said={said} />}
    >
      {move && <Moves {...on(MOVE_AT)} />}
      {frame && <Looks />}
      {frame && FRAME.map((g) => <Group key={g.name} g={g} {...on(FRAME_AT)} />)}
      {frame && (
        <Note>One of each; a second tap takes it out again. “+ compare” takes several: a render each.</Note>
      )}
    </Shell>
  );
}
