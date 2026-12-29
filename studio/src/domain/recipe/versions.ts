import { inUse, type Phrase, type Recipe } from "@/domain/recipe/recipe";
// Every phrase with versions is one axis; the renders are every combination.
import { CLIP_ROWS, PERSON_ROWS, SCENE_ROWS, TOGETHER } from "@/domain/recipe/rows";

export type Axis = { owner: string; row: string; phrase: Phrase; values: string[] };

/** Two texts that read the same, case and spaces aside: one render, not two. */
const key = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");
export const sameText = (a: string, b: string) => key(a) === key(b);

/** A phrase's text and its versions, each once and non-empty, the phrase's own first: one render each. */
export const valuesOf = (p: Phrase) =>
  [p.t, ...p.versions].filter((t, i, all) => t.trim() && all.findIndex((x) => sameText(x, t)) === i);

/** Whether a phrase already says this, as its text or a version. */
export const says = (p: Phrase, t: string) => [p.t, ...p.versions].some((x) => sameText(x, t));

export function axes(r: Recipe): Axis[] {
  const out: Axis[] = [];
  // a phrase emptied while its sheet is open is not in the prompt, so it varies nothing
  const add = (owner: string, row: string, p: Phrase) => {
    const values = valuesOf(p);
    if (p.on && p.t.trim() && values.length > 1) out.push({ owner, row, phrase: p, values });
  };
  const uses = inUse(r); // versions in a row that is not sent would repeat the same render
  if (uses.rows) for (const row of CLIP_ROWS) for (const p of r.video[row.id]) add("Clip", row.label, p);
  if (!uses.picture) return out;
  for (const c of r.cast) for (const row of PERSON_ROWS) for (const p of c[row.id]) add(c.name, row.label, p);
  // a render from before Others was a row has none
  for (const row of SCENE_ROWS) for (const p of r.scene[row.id] ?? []) add("Scene", row.label, p);
  // edited on the scene's tab, and named by who does it to whom so two pairs' versions read apart
  const name = (id: string) => r.cast.find((c) => c.id === id)?.name ?? "";
  for (const p of r.together) add("Scene", `${TOGETHER.label} (${name(p.from)} → ${name(p.to)})`, p);
  return out;
}
/** One map of phrase id to text per render, before seeds. */
export function combos(r: Recipe) {
  let acc = [new Map<string, string>()];
  for (const a of axes(r)) acc = acc.flatMap((m) => a.values.map((v) => new Map([...m, [a.phrase.id, v]])));
  return acc;
}
/** The recipe one render was made with: each phrase as the version it used, with no versions left. Reuse gets exactly that. */
export function collapse(r: Recipe, choice: Map<string, string>): Recipe {
  const fix = <T extends Phrase>(ps: T[]) =>
    ps.map((p) => ({ ...p, t: choice.get(p.id) ?? p.t, versions: [] }));
  const uses = inUse(r);
  const rows = Object.fromEntries(CLIP_ROWS.map(({ id }) => [id, fix(r.video?.[id] ?? [])]));
  const made = uses.rows ? { ...r, video: { ...r.video, ...rows } } : r;
  if (!uses.picture) return made; // its rows were not read, so they stay as written
  return {
    ...made,
    cast: r.cast.map((c) => ({
      ...c,
      who: fix(c.who),
      look: fix(c.look),
      wear: fix(c.wear),
      doing: fix(c.doing),
    })),
    scene: {
      ...r.scene,
      others: fix(r.scene.others ?? []),
      where: fix(r.scene.where),
      shot: fix(r.scene.shot),
      style: fix(r.scene.style),
      extra: fix(r.scene.extra),
    },
    together: fix(r.together),
  };
}
