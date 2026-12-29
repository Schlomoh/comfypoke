// The camera as one choice a group: of the picture (Shot's phrases), or of how a clip's camera moves (Motion's).
import { useAtom } from "jotai";

import { CLIP, phrasesOf, rowLens, type RowRef } from "@/domain/people/cast";
import {
  FRAME,
  lookOf,
  LOOKS,
  MOVES,
  pickFrame,
  pickMove,
  putLook,
  pickedIn,
  pickedMove,
  setMove,
  SIZES,
  SPEEDS,
} from "@/domain/recipe/camera";
import type { Phrase } from "@/domain/recipe/recipe";
import { openAtom } from "@/features/prompt/state";
import { recipeAtom } from "@/state/studio";
import { Chip, ChipRow } from "@/ui/chip";
import { useWide } from "@/ui/media";
import { Sheet } from "@/ui/modal";
import { Pane } from "@/ui/pane";
import { Segmented } from "@/ui/segmented";
import { Heading, Note } from "@/ui/text";

const FRAME_AT: RowRef = { key: "scene", row: "shot" };
const MOVE_AT: RowRef = { key: CLIP, row: "motion" };
type Props = { phrases: Phrase[]; edit: (change: (ps: Phrase[]) => Phrase[]) => void };

function Frame({ phrases, edit }: Props) {
  return FRAME.map((g) => {
    const picked = pickedIn(phrases, g);
    return (
      <section key={g.name} className="flex flex-col gap-1.5">
        <Heading>{g.name}</Heading>
        <ChipRow>
          {g.choices.map((c) => (
            <Chip
              key={c.label}
              tone={c === picked ? "picked" : "quiet"}
              aria-pressed={c === picked}
              title={c.text}
              onClick={() => edit((ps) => pickFrame(ps, g, c))}
            >
              {c.label}
            </Chip>
          ))}
        </ChipRow>
      </section>
    );
  });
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
  const now = pickedMove(phrases);
  const still = MOVES.find((m) => m.verb === now?.verb)?.still;
  return (
    <>
      <ChipRow>
        {MOVES.map((m) => (
          <Chip
            key={m.verb}
            tone={m.verb === now?.verb ? "picked" : "quiet"}
            aria-pressed={m.verb === now?.verb}
            title={`the camera ${m.verb}`}
            onClick={() => edit((ps) => pickMove(ps, m.verb))}
          >
            {m.label}
          </Chip>
        ))}
      </ChipRow>
      {now && !still && (
        <>
          <Heading>How far</Heading>
          <Segmented
            value={now.size}
            options={SIZES.map((s) => ({ value: s, label: s }))}
            onChange={(size) => edit((ps) => setMove(ps, { size }))}
          />
          <Heading>How fast</Heading>
          <Segmented
            value={now.speed}
            options={SPEEDS.map((s) => ({ value: s, label: s }))}
            onChange={(speed) => edit((ps) => setMove(ps, { speed }))}
          />
        </>
      )}
      <Note>One move a shot holds best.</Note>
    </>
  );
}

export function CameraSheet() {
  const [open, setOpen] = useAtom(openAtom);
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const Shell = useWide() ? Pane : Sheet; // on a desktop, in the editor's column beside the image
  const of = open?.kind === "camera" ? open.of : null;
  const at = of === "move" ? MOVE_AT : FRAME_AT;
  const props: Props = {
    phrases: phrasesOf(recipe, at),
    edit: (change) => setRecipe((r) => rowLens(at).edit(r, change)),
  };
  return (
    <Shell open={!!of} onClose={() => setOpen(null)} title={of === "move" ? "Camera move" : "Camera"}>
      {of === "frame" && <Looks />}
      {of === "frame" && <Frame {...props} />}
      {of === "move" && <Moves {...props} />}
      {of === "frame" && <Note>One of each at most; a second tap takes it out again.</Note>}
    </Shell>
  );
}
