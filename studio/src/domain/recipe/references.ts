// What a clip takes from reference images, numbered as H3 is told of them (docs/VIDEO_PROMPT_WRITING_GUIDE_ref_en.md in
// MiniMaxAI/MiniMax-H3): each image is a <Picture N>, and what is taken from one a <Subject N>. Somebody in the cast with
// a face photo is a reference by that alone.
import { noun } from "@/domain/presets/gender";
import { and, chosen, NO_LABELS, verbatim, type Labels, type Pick } from "@/domain/recipe/compose";
import { laterShots, type Person, type Recipe, type Reference } from "@/domain/recipe/recipe";

/** Where an image to send is kept: a face photo or a render, by its id. */
export type Picture = { face: string } | { image: string };
export type Subjects = {
  pictures: Picture[]; // in the order they are sent
  defined: string[];
  kept: string[];
  labels: Labels;
  style: string | null;
};

/** Whether such a reference is somebody's in the cast. */
export const ofSomebody = (use: Reference["use"]) => use === "person" || use === "outfit";
/** Whose it is; undefined when that person has left the cast, which has to be answered before it can be sent. */
export const whose = ({ cast }: Recipe, ref: Reference): Person | undefined =>
  cast.find((c) => c.id === ref.who);

/** The references after people were replaced. A person's id is a place in the cast, the same in every recipe for the first
 * one, and says nothing of who is there: a reference goes along with a saved character, and is asked about otherwise. */
export const rehomed = (refs: Reference[], was: readonly Person[], now: readonly Person[]) =>
  refs.map((x) => {
    const them = was.find((c) => c.id === x.who);
    if (them && now.includes(them)) return x;
    const same = them?.savedId && now.find((c) => c.savedId === them.savedId);
    return { ...x, who: same ? same.id : null };
  });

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
  const shots = [0, ...laterShots(r.video)].map((_, i) => `[Shot ${i + 1}]`).join(", ");
  const picture = (p: Picture) => `<Picture ${out.pictures.push(p)}>`;
  const subject = (is: string, stays: string) => {
    const label = `<Subject ${out.defined.length + 1}>`;
    out.defined.push(`${label} is ${is}.`);
    out.kept.push(`${label} (appears in ${shots}): ${stays}.`);
    return label;
  };
  for (const c of r.cast) {
    const own = refs.filter((x) => x.use === "person" && whose(r, x)?.id === c.id);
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
  const shown = (use: keyof typeof KINDS, xs: Reference[]) => {
    const [name, stays] = KINDS[use];
    const is = xs.map((x) => verbatim(x.is)).filter(Boolean);
    const from = and(xs.map((x) => picture({ image: x.image })));
    return { is, label: subject([`${name} in ${from}`, ...is].join(", "), stays) };
  };
  for (const c of r.cast) {
    const worn = refs.filter((x) => x.use === "outfit" && whose(r, x)?.id === c.id);
    if (worn.length) out.labels.wear[c.id] = and(worn.map((x) => shown("outfit", [x]).label));
  }
  // a shot has one place and one style, so several images of either show the same one
  const [places, styles] = (["place", "style"] as const).map((use) => refs.filter((x) => x.use === use));
  if (places.length) out.labels.place = shown("place", places).label;
  for (const x of refs.filter((y) => y.use === "object")) {
    const { label, is } = shown("object", [x]);
    out.labels.objects.push(is.length ? `${label}, ${is[0]},` : label);
  }
  if (styles.length) out.style = shown("style", styles).label;
  return out;
}
