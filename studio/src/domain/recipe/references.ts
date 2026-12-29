import { noun } from "@/domain/presets/gender";
// What a clip takes from reference images, numbered as H3 is told of them (docs/VIDEO_PROMPT_WRITING_GUIDE_ref_en.md in
// MiniMaxAI/MiniMax-H3): each image is a <Picture N>, and what is taken from one a <Subject N>. Somebody in the cast with
// a face photo is a reference by that alone.
import { and, chosen, NO_LABELS, verbatim, type Labels, type Pick } from "@/domain/recipe/compose";
import type { Person, Recipe, Reference } from "@/domain/recipe/recipe";

/** Where an image to send is kept: a face photo or a render, by its id. */
export type Picture = { face: string } | { image: string };
export type Subjects = {
  pictures: Picture[]; // in the order they are sent
  defined: string[];
  kept: string[];
  labels: Labels;
  style: string | null;
};

/** Whose reference it is: a person or an outfit is somebody's in the cast, the first one's when that one has left. */
export const whose = ({ cast }: Recipe, ref: Reference): Person =>
  cast.find((c) => c.id === ref.who) ?? cast[0];

/** What each kind but a person is called and what of it stays, for H3. */
const KINDS = {
  outfit: ["the outfit", "fully_preserved - its cut, colors and materials are retained"],
  place: ["the place", "fully_preserved - its layout, furnishings and colors are retained"],
  object: ["the object", "fully_preserved - its shape, colors and markings are retained"],
  style: [
    "the visual style",
    "attribute_transfer - its medium, palette and light are used; what it shows is not",
  ],
} as const;

export function subjects(r: Recipe, pick: Pick): Subjects {
  const out: Subjects = {
    pictures: [],
    defined: [],
    kept: [],
    labels: { ...NO_LABELS, person: {}, wear: {}, objects: [] },
    style: null,
  };
  const { refs } = r.video;
  const picture = (p: Picture) => `<Picture ${out.pictures.push(p)}>`;
  const subject = (is: string, stays: string) => {
    const label = `<Subject ${out.defined.length + 1}>`;
    out.defined.push(`${label} is ${is}.`);
    out.kept.push(`${label} (appears in [Shot 1]): ${stays}.`);
    return label;
  };
  for (const c of r.cast) {
    const own = refs.filter((x) => x.use === "person" && whose(r, x).id === c.id);
    const from = [...(c.face ? [{ face: c.face }] : []), ...own.map((x) => ({ image: x.image }))].map(
      picture,
    );
    if (!from.length) continue;
    const about = [...own.map((x) => verbatim(x.is)), ...chosen(c.who, pick), ...chosen(c.look, pick)];
    out.labels.person[c.id] = subject(
      [`the ${noun(c.gender)} in ${and(from)}`, ...about.filter(Boolean)].join(", "),
      "partially_preserved - the face, hair and build are retained; the clothes, pose and surroundings are new",
    );
  }
  for (const x of refs) {
    if (x.use === "person") continue;
    const [name, stays] = KINDS[x.use];
    const is = verbatim(x.is);
    const label = subject(`${name} in ${picture({ image: x.image })}${is && `, ${is}`}`, stays);
    if (x.use === "outfit") out.labels.wear[whose(r, x).id] = label;
    else if (x.use === "place") out.labels.place ??= label;
    else if (x.use === "style") out.style ??= label;
    else out.labels.objects.push(is ? `${label}, ${is},` : label);
  }
  return out;
}
