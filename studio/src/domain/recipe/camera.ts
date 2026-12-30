// The camera as single choices, or several to compare: what the frame shows. A choice is a phrase of the Shot row like any
// other, told by its text, so nothing is kept twice and one typed or picked there is known here. How a clip moves: camera-move.ts.
// The texts say what is seen. A phone, a photographer or who holds the camera is drawn into the picture when it is named.
import { compared, compares, comparing, restored, single, swap, textsOf } from "@/domain/recipe/camera-row";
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

/** The Shot row with a choice added to those a group compares, or taken out of them. */
export const compareFrame = (ps: Phrase[], g: CameraGroup, c: Choice) =>
  compared(
    ps,
    (t) => !!choiceIn(g, t),
    c.text,
    (t) => saysIt(c, t),
  );
export const oneFrame = (ps: Phrase[], g: CameraGroup) => single(ps, (t) => !!choiceIn(g, t));
export const frameAsBefore = (now: Phrase[], before: Phrase[], g: CameraGroup) =>
  restored(now, before, (t) => !!choiceIn(g, t));

/** Every choice of a group that is rendered: one, or those compared. */
export const framesIn = (ps: Phrase[], g: CameraGroup) =>
  textsOf(ps, (t) => !!choiceIn(g, t)).flatMap((t) => choiceIn(g, t) ?? []);
/** Whether a tap adds to a group rather than replaces its choice. */
export const comparingFrame = (ps: Phrase[], g: CameraGroup) => comparing(ps, (t) => !!choiceIn(g, t));
/** Whether a phrase of a group has versions, typed ones too, also while it is switched off: a look leaves those alone. */
const comparesFrame = (ps: Phrase[], g: CameraGroup) => compares(ps, (t) => !!choiceIn(g, t));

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

/** `clip`: the style as a clip is told of it. `before`: the light it came with in an earlier release, taken off with it but no
 * longer put on. */
export type Look = {
  label: string;
  style: string;
  clip: string;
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
    clip: "live-action, unedited everyday phone video, true-to-life colors",
    before: "flat available light",
    frame: ["Snapshot", "Cut off", "All sharp"],
  },
  {
    label: "Phone, flash",
    style: "unedited party photo, pale skin, dark background",
    clip: "live-action, unedited party video, pale skin, dark background",
    light: "hard direct flash",
    frame: ["Snapshot", "Tilted", "All sharp"],
  },
  {
    label: "Old phone",
    style: "grainy low-resolution photo, washed-out colors",
    clip: "live-action, grainy low-resolution video, washed-out colors",
    light: "uneven light with blown-out highlights",
    frame: ["Snapshot", "Cut off", "All sharp"],
  },
  {
    label: "Film",
    style: "film photo with natural grain",
    clip: "live-action, cinematic, shot on film with natural grain",
    frame: ["Soft background"],
  },
  {
    label: "Studio",
    style: "studio photo on a plain backdrop",
    clip: "live-action, a studio with a plain backdrop",
    light: "bright high-key studio light",
    frame: ["Eye level", "Centered"],
  },
];

/** What is said of a picture and would be wrong of a clip, which H3 would open as the still it is called. */
const FILMED: readonly (readonly [string, string])[] = [
  ...LOOKS.map((l) => [l.style, l.clip] as const),
  // the Style presets of presets/scene.ts
  ["e-commerce catalog photo", "live-action, clean product video"],
  ["candid lifestyle photo", "live-action, candid lifestyle video"],
  ["instant film snapshot", "live-action, shot on faded instant film"],
  ["casual snapshot from a few steps away", "casually filmed from a few steps away"],
];
export const filmedText = (t: string) => FILMED.find(([still]) => sameText(still, t))?.[1] ?? t;
/** Phrases as a clip says them: what our own looks and choices call a photo is a video. What is typed stays as it is. */
export const filmed = (ps: Phrase[]) =>
  ps.map((p) => ({ ...p, t: filmedText(p.t), versions: p.versions.map(filmedText) }));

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
 * so does what is picked already. A group that compares is left as it is, on and off. */
export function putLook(rows: Rows, look: Look, beside = false): Rows {
  const was = lookOf(rows);
  let { shot, style } = rows;
  if (was) {
    style = without(style, was.style);
    shot = without(without(shot, was.light), was.before).filter(
      (p) => p.versions.length > 0 || !was.frame.includes(frameOf(p.t)?.label ?? ""),
    );
  }
  if (was === look) return { shot, style };
  for (const g of FRAME)
    for (const c of g.choices)
      if (
        look.frame.includes(c.label) &&
        pickedIn(shot, g) !== c &&
        !comparesFrame(shot, g) &&
        !(beside && holds(shot, g))
      )
        shot = pickFrame(shot, g, c);
  return { shot: look.light ? withPhrase(shot, look.light) : shot, style: withPhrase(style, look.style) };
}
