// What Generate sends: one render per combination of versions, once per seed, each its own job. With
// shared seeds the versions of one seed differ only by the phrases that vary.

import type { Triggers } from "@/domain/looks/loras";
import { compose } from "@/domain/recipe/compose";
import { inUse, seedsOf, withSeeds, type Phrase, type Recipe } from "@/domain/recipe/recipe";
import { gist, script } from "@/domain/recipe/script";
import { axes, collapse, combos } from "@/domain/recipe/versions";

export const randomSeed = () => Math.floor(Math.random() * 2 ** 32);

export type Planned = {
  prompt: string;
  script?: string; // a clip's: what is sent, of which `prompt` is the short of it
  seed: number | null;
  recipe: Recipe;
  changes: string[];
  seedLabel: string;
};

function seedLabel(r: Recipe, s: number, seed: number | null) {
  const { count } = seedsOf(r);
  if (r.sameSeed) return count > 1 ? `seed ${s + 1} of ${count}` : "one seed";
  return seed == null ? "random seed" : `seed ${seed}`;
}

/** Seeds outermost, so the versions of one seed sit next to each other in the library. */
export function plan(r: Recipe, triggers: Triggers, base = seedsOf(r).seed ?? randomSeed()): Planned[] {
  const { seed: fixed, count } = seedsOf(r);
  const { clip } = inUse(r);
  const ax = axes(r);
  const out: Planned[] = [];
  for (let s = 0; s < count; s++)
    for (const choice of combos(r)) {
      const pick = (p: Phrase) => choice.get(p.id) ?? p.t;
      let seed: number | null = fixed == null ? null : fixed + out.length;
      if (r.sameSeed) seed = base + s;
      out.push({
        ...(clip
          ? { prompt: gist(r, triggers, pick), script: script(r, triggers, pick) }
          : { prompt: compose(r, triggers, pick) }),
        seed,
        recipe: withSeeds(collapse(r, choice), { seed, count: 1 }), // what Reuse brings back: this render exactly
        changes: ax.map((a) => `${a.owner} · ${a.row}: ${choice.get(a.phrase.id)}`),
        seedLabel: seedLabel(r, s, seed),
      });
    }
  return out;
}

/** How many renders Generate sends. */
export const runCount = (r: Recipe) => axes(r).reduce((m, a) => m * a.values.length, 1) * seedsOf(r).count;

const word = (r: Recipe) => (inUse(r).clip ? "clip" : "render");

/** How the run count comes about, in words: "5 versions × 2 seeds", "3 seeds", "1 render". */
export function runsSaid(r: Recipe) {
  const { count } = seedsOf(r);
  const versions = runCount(r) / count;
  if (versions > 1 && count > 1) return `${versions} versions × ${count} seeds`;
  if (versions > 1) return `${versions} versions`;
  return count > 1 ? `${count} seeds` : `1 ${word(r)}`;
}

/** "6 renders: 3 wearing × 2 shot", or null for a single render. */
export function summary(r: Recipe) {
  const n = runCount(r);
  const { count } = seedsOf(r);
  if (n === 1) return null;
  const parts = [
    ...axes(r).map((a) => `${a.values.length} ${a.row.toLowerCase()}`),
    ...(count > 1 ? [`${count} seeds`] : []),
  ];
  return `${n} ${word(r)}s: ${parts.join(" × ")}`;
}
