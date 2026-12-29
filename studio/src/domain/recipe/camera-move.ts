// How a clip's camera moves, as phrases of the Motion row, in the words MiniMax's prompt guide gives H3: a move, then its
// size and speed.
import { compared, comparing, restored, single, swap, textsOf } from "@/domain/recipe/camera-row";
import type { Phrase } from "@/domain/recipe/recipe";
import { sameText, valuesOf } from "@/domain/recipe/versions";

export const SIZES = ["small", "medium", "large"] as const;
export const SPEEDS = ["slow", "normal", "fast"] as const;
export type Move = { verb: string; size: (typeof SIZES)[number]; speed: (typeof SPEEDS)[number] };
type MoveChoice = { label: string; verb: string; still?: true };

/** `still`: it has no size and speed. */
export const MOVES: readonly MoveChoice[] = [
  { label: "Still", verb: "holds still", still: true },
  { label: "Handheld", verb: "shakes slightly", still: true },
  { label: "Push in", verb: "pushes in" },
  { label: "Pull out", verb: "pulls out" },
  { label: "Zoom in", verb: "zooms in" },
  { label: "Pan left", verb: "pans left" },
  { label: "Pan right", verb: "pans right" },
  { label: "Tilt up", verb: "tilts up" },
  { label: "Tilt down", verb: "tilts down" },
  { label: "Slide left", verb: "trucks left" },
  { label: "Slide right", verb: "trucks right" },
  { label: "Around", verb: "arcs around the subject" },
  { label: "Follow", verb: "tracks the subject" },
];
const PLAIN = { size: "medium", speed: "normal" } as const;
/** The built-in presets that are a move. */
const PRESET_MOVES: Readonly<Record<string, Move>> = {
  "the camera pushes in slowly": { ...PLAIN, verb: "pushes in", speed: "slow" },
  "the camera pulls back slowly": { ...PLAIN, verb: "pulls out", speed: "slow" },
  "the camera circles to the left": { ...PLAIN, verb: "arcs around the subject" },
  "the camera follows from behind": { ...PLAIN, verb: "tracks the subject" },
  "handheld camera with a slight sway": { ...PLAIN, verb: "shakes slightly" },
};

/** "the camera pushes in with small amplitude at slow speed"; the middle of either is not said, as the guide has it. */
export const sayMove = ({ verb, size, speed }: Move) =>
  `the camera ${verb}${size === "medium" ? "" : ` with ${size} amplitude`}${speed === "normal" ? "" : ` at ${speed} speed`}`;

const SAID = new RegExp(
  `^the camera (${MOVES.map((m) => m.verb).join("|")})(?: with (small|large) amplitude)?(?: at (slow|fast) speed)?$`,
  "i",
);
/** The move a phrase of the Motion row is, or null when it is about something else. */
export function moveOf(text: string): Move | null {
  const t = text.trim();
  const preset = Object.entries(PRESET_MOVES).find(([k]) => sameText(k, t));
  if (preset) return preset[1];
  const m = SAID.exec(t);
  if (!m) return null;
  const [verb, size = "medium", speed = "normal"] = m.slice(1).map((x) => x?.toLowerCase());
  return { verb, size: size as Move["size"], speed: speed as Move["speed"] };
}
export const moveLabel = (text: string) => {
  const m = moveOf(text);
  const c = m && MOVES.find((x) => x.verb === m.verb);
  if (!m || !c) return text;
  const how = [m.size === "medium" ? "" : m.size, m.speed === "normal" ? "" : m.speed].filter(Boolean);
  return [c.label, ...how].join(", ");
};

/** The Motion row with a move picked in place of the one there; picked again as it is, it goes. */
export function pickMove(ps: Phrase[], verb: string) {
  const now = pickedMove(ps);
  const next = { ...PLAIN, ...(isStill(verb) ? {} : now), verb };
  return swap(
    ps,
    (t) => !!moveOf(t),
    sayMove(next),
    (t) => moveOf(t)?.verb === verb,
  );
}
const isMove = (t: string) => !!moveOf(t);
const isStill = (verb: string) => !!MOVES.find((m) => m.verb === verb)?.still;
/** The Motion row with a move added to those compared, at the same size and speed, or taken out of them. */
export function compareMove(ps: Phrase[], verb: string) {
  const like = movesIn(ps).find((m) => !isStill(m.verb));
  return compared(
    ps,
    isMove,
    sayMove({ ...PLAIN, ...(isStill(verb) ? {} : like), verb }),
    (t) => moveOf(t)?.verb === verb,
  );
}
export const oneMove = (ps: Phrase[]) => single(ps, isMove);
export const moveAsBefore = (now: Phrase[], before: Phrase[]) => restored(now, before, isMove);
export const movesIn = (ps: Phrase[]) => textsOf(ps, isMove).flatMap((t) => moveOf(t) ?? []);
export const comparingMove = (ps: Phrase[]) => comparing(ps, isMove);
/** The move there with another size or speed, and every one compared with it. Two that say the same then are one. */
export const setMove = (ps: Phrase[], change: Partial<Move>) => {
  const to = (t: string) => {
    const m = moveOf(t);
    return m && !isStill(m.verb) ? sayMove({ ...m, ...change }) : t;
  };
  return ps.map((p) => {
    if (!p.on || !isMove(p.t)) return p;
    const [t, ...versions] = valuesOf({ ...p, t: to(p.t), versions: p.versions.map(to) });
    return { ...p, t, versions };
  });
};
export const pickedMove = (ps: Phrase[]) =>
  ps
    .filter((p) => p.on)
    .map((p) => moveOf(p.t))
    .find(Boolean) ?? null;
