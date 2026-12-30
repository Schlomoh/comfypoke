// How a clip's camera moves, as phrases of the Motion row, in the words MiniMax's prompt guide gives H3: a move, then its
// size and speed.
import { compared, comparing, restored, single, swap, textsOf } from "@/domain/recipe/camera-row";
import type { Phrase } from "@/domain/recipe/recipe";
import { sameText, valuesOf } from "@/domain/recipe/versions";

export const SIZES = ["small", "medium", "large"] as const;
export const SPEEDS = ["slow", "normal", "fast"] as const;
/** `toward`: what it goes to, and where that is in the picture. */
export type Move = {
  verb: string;
  size: (typeof SIZES)[number];
  speed: (typeof SPEEDS)[number];
  toward?: string;
};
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

/** "the camera pushes in with small amplitude at slow speed toward her hands"; the middle of either is not said, as the guide
 * has it. */
export const sayMove = ({ verb, size, speed, toward }: Move) =>
  `the camera ${verb}${size === "medium" ? "" : ` with ${size} amplitude`}${speed === "normal" ? "" : ` at ${speed} speed`}${toward ? ` toward ${toward}` : ""}`;

/** What a move goes to is a thing, with no clause of what somebody does, which is not the camera's. */
const CLAUSE = String.raw`(?<![\w-])(?:as|while|when|before|after|until|then|and (?:she|he|they|it))(?![\w-])`;
const STOP = String.raw`[,.;:](?=\s|$)`; // not the one of "1.5"
const LONGEST = 60;
const TARGET = `(?:(?!${CLAUSE}|${STOP}).){1,${LONGEST}}`;
/** The thing at the start of what somebody typed, in whole words. */
export function targetIn(typed: string) {
  const [thing] = typed.trim().split(new RegExp(`${STOP}|${CLAUSE}`, "i"));
  return thing.length > LONGEST ? thing.slice(0, LONGEST).replace(/\s+\S*$/, "") : thing.trim();
}
const SAID = new RegExp(
  `^the camera (${MOVES.map((m) => m.verb).join("|")})(?: with (small|large) amplitude)?(?: at (slow|fast) speed)?(?: toward (${TARGET}))?$`,
  "i",
);
/** The move a phrase of the Motion row is, or null when it is about something else. */
export function moveOf(text: string): Move | null {
  const t = text.trim();
  const preset = Object.entries(PRESET_MOVES).find(([k]) => sameText(k, t));
  if (preset) return preset[1];
  const m = SAID.exec(t);
  if (!m) return null;
  const [verb, size = "medium", speed = "normal"] = m.slice(1, 4).map((x) => x?.toLowerCase());
  const toward = m[4] ? { toward: m[4] } : {}; // as it was typed
  return { verb, size: size as Move["size"], speed: speed as Move["speed"], ...toward };
}
export const moveLabel = (text: string) => {
  const m = moveOf(text);
  const c = m && MOVES.find((x) => x.verb === m.verb);
  if (!m || !c) return text;
  const how = [
    m.size === "medium" ? "" : m.size,
    m.speed === "normal" ? "" : m.speed,
    m.toward ? `to ${m.toward}` : "",
  ].filter(Boolean);
  return [c.label, ...how].join(", ");
};

/** The Motion row with a move picked in place of the one there; picked again as it is, it goes. */
export function pickMove(ps: Phrase[], verb: string) {
  const now = pickedMove(ps);
  const next = { ...PLAIN, ...(isStill(verb) ? {} : now), toward: undefined, verb }; // another move goes elsewhere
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
    sayMove({ ...PLAIN, ...(isStill(verb) ? {} : like), toward: undefined, verb }),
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
