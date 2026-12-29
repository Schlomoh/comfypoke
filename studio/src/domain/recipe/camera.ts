// The camera as single choices: what the frame shows, and in a clip how it moves. A choice is a phrase of the Shot row
// (a move, of Motion) like any other, told by its text, so nothing is kept twice and one typed or picked there is known here.
// The texts say what is seen. A phone, a photographer or who holds the camera is drawn into the picture when it is named.
import { phrase, type Phrase } from "@/domain/recipe/recipe";
import { sameText } from "@/domain/recipe/versions";

/** `also`: built-in presets that say the same. */
export type Choice = { label: string; text: string; also?: readonly string[] };
export type CameraGroup = { name: string; choices: readonly Choice[] };

export const FRAME: readonly CameraGroup[] = [
  {
    name: "Taken as",
    choices: [
      { label: "Selfie", text: "selfie at arm's length, looking straight out of the picture" },
      { label: "Mirror", text: "seen in a mirror", also: ["mirror reflection"] },
      { label: "Snapshot", text: "casual snapshot from a few steps away" },
      { label: "Unnoticed", text: "candid moment, nobody looking out of the picture" },
      { label: "Own eyes", text: "first-person view" },
      { label: "Fixed spot", text: "seen from a fixed low spot across the room" },
    ],
  },
  {
    name: "Distance",
    choices: [
      { label: "Detail", text: "extreme close-up" },
      { label: "Face", text: "close-up of the face", also: ["tight portrait"] },
      { label: "Waist up", text: "waist-up shot" },
      { label: "Knees up", text: "three-quarter body shot" },
      { label: "Full body", text: "full body shot" },
      { label: "Wide", text: "wide shot, small figures in a large place" },
    ],
  },
  {
    name: "Angle",
    choices: [
      { label: "Eye level", text: "at eye level", also: ["eye-level camera"] },
      { label: "From below", text: "low angle", also: ["slightly low angle"] },
      { label: "From above", text: "high angle" },
      { label: "Overhead", text: "overhead shot" },
      { label: "Side", text: "side profile" },
      { label: "Behind", text: "back view" },
    ],
  },
  {
    name: "In the frame",
    choices: [
      { label: "Centered", text: "centered composition" },
      {
        label: "Off-center",
        text: "subject off-center, empty space beside",
        also: ["subject off-center, negative space"],
      },
      { label: "Tilted", text: "slightly tilted frame" },
      { label: "Cut off", text: "loosely framed, cut off by the edge of the picture" },
      { label: "Through a door", text: "seen through a doorway", also: ["shot through a doorway"] },
      { label: "Something in front", text: "blurred objects close in front", also: ["foreground blur"] },
    ],
  },
  {
    name: "Sharpness",
    choices: [
      { label: "All sharp", text: "everything in focus, front to back" },
      {
        label: "Soft background",
        text: "soft, blurred background",
        also: ["85mm lens, shallow depth of field"],
      },
      { label: "Wide lens", text: "wide-angle view", also: ["wide-angle 24mm"] },
    ],
  },
];

const saysIt = (c: Choice, t: string) => [c.text, ...(c.also ?? [])].some((x) => sameText(x, t));
const choiceIn = (g: CameraGroup, t: string) => g.choices.find((c) => saysIt(c, t));
/** The choice a phrase of the Shot row is, or undefined when it is about something else: the light. */
export const frameOf = (t: string) => FRAME.map((g) => choiceIn(g, t)).find(Boolean);

/** The row with one phrase out of those `is` knows: the new text in the first one's place, versions kept, or with none
 * there after the rest. The one already picked goes; switched off, it comes back on. */
function swap(ps: Phrase[], is: (t: string) => boolean, text: string, same: (t: string) => boolean) {
  const at = ps.findIndex((p) => is(p.t));
  if (at === -1) return [...ps, phrase(text)];
  const was = ps[at];
  const rest = ps.filter((p, i) => i !== at && !is(p.t));
  if (same(was.t) && was.on) return rest;
  const put = { ...was, on: true, t: text, versions: was.versions.filter((v) => !sameText(v, text)) };
  const before = ps.slice(0, at).filter((p) => !is(p.t)).length;
  return [...rest.slice(0, before), put, ...rest.slice(before)];
}

/** The Shot row with a choice picked, in place of the group's other one; picked again, it goes. */
export const pickFrame = (ps: Phrase[], g: CameraGroup, c: Choice) =>
  swap(
    ps,
    (t) => !!choiceIn(g, t),
    c.text,
    (t) => saysIt(c, t),
  );

/** Whether the row says anything of a group already, switched off or as a version too. */
export const holds = (ps: Phrase[], g: CameraGroup) =>
  ps.some((p) => [p.t, ...p.versions].some((t) => choiceIn(g, t)));

/** What of a group is picked in the row, a switched-off one not. */
export const pickedIn = (ps: Phrase[], g: CameraGroup) =>
  ps
    .filter((p) => p.on)
    .map((p) => choiceIn(g, p.t))
    .find(Boolean);

// ---- a look: several choices at once, with a phrase of Style and maybe one of the light

/** `before`: the light it came with in an earlier release, taken off with it but no longer put on. */
export type Look = {
  label: string;
  style: string;
  light?: string;
  before?: string;
  frame: readonly string[];
};
/** What makes a picture read as taken in passing is in the frame (all sharp, cut off, uneven light), not in its name. A look
 * says the light only where the light is the look: "Phone" goes on scenes at night too, and those keep their own. */
export const LOOKS: readonly Look[] = [
  {
    label: "Phone",
    style: "unedited everyday photo, true-to-life colors",
    before: "flat available light",
    frame: ["Snapshot", "Cut off", "All sharp"],
  },
  {
    label: "Phone, flash",
    style: "unedited party photo, pale skin, dark background",
    light: "hard direct flash",
    frame: ["Snapshot", "Tilted", "All sharp"],
  },
  {
    label: "Old phone",
    style: "grainy low-resolution photo, washed-out colors",
    light: "uneven light with blown-out highlights",
    frame: ["Snapshot", "Cut off", "All sharp"],
  },
  { label: "Film", style: "film photo with natural grain", frame: ["Soft background"] },
  {
    label: "Studio",
    style: "studio photo on a plain backdrop",
    light: "bright high-key studio light",
    frame: ["Eye level", "Centered"],
  },
];

type Rows = { shot: Phrase[]; style: Phrase[] };
export const lookOf = ({ style }: Rows) =>
  LOOKS.find((l) => style.some((p) => p.on && sameText(p.t, l.style)));

const without = (ps: Phrase[], t?: string) => (t ? ps.filter((p) => !sameText(p.t, t)) : ps);

/** The row with a phrase in it, switched on; one there already stays as it is, with its versions. */
const withPhrase = (ps: Phrase[], t: string) =>
  ps.some((p) => sameText(p.t, t))
    ? ps.map((p) => (sameText(p.t, t) ? { ...p, on: true } : p))
    : [...ps, phrase(t)];

/** The rows with a look put on, in place of the one there; the same again takes it off. What else is written stays; with `beside`,
 * so does what is picked already. */
export function putLook(rows: Rows, look: Look, beside = false): Rows {
  const was = lookOf(rows);
  let { shot, style } = rows;
  if (was) {
    style = without(style, was.style);
    shot = without(without(shot, was.light), was.before).filter(
      (p) => !was.frame.includes(frameOf(p.t)?.label ?? ""),
    );
  }
  if (was === look) return { shot, style };
  for (const g of FRAME)
    for (const c of g.choices)
      if (look.frame.includes(c.label) && pickedIn(shot, g) !== c && !(beside && holds(shot, g)))
        shot = pickFrame(shot, g, c);
  return { shot: look.light ? withPhrase(shot, look.light) : shot, style: withPhrase(style, look.style) };
}

// ---- how it moves, in the words MiniMax's prompt guide gives H3: a move, then its size and speed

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
  const still = MOVES.find((m) => m.verb === verb)?.still;
  const next = { ...PLAIN, ...(still ? {} : now), verb };
  return swap(
    ps,
    (t) => !!moveOf(t),
    sayMove(next),
    (t) => moveOf(t)?.verb === verb,
  );
}
/** The move there with another size or speed. */
export const setMove = (ps: Phrase[], change: Partial<Move>) => {
  const now = pickedMove(ps);
  return now
    ? swap(
        ps,
        (t) => !!moveOf(t),
        sayMove({ ...now, ...change }),
        () => false,
      )
    : ps;
};
export const pickedMove = (ps: Phrase[]) =>
  ps
    .filter((p) => p.on)
    .map((p) => moveOf(p.t))
    .find(Boolean) ?? null;
