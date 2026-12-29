// Sort it out: an idea in the user's own words, put into the recipe's rows by a small language model on the worker
// (graphs/write.py). It is told what to do here and not trusted: a phrase that is not made of the idea's words is left out,
// what found no place is said, and what it is taken with (selfie, phone, from above) is told from the words by code.
import { isPlaceholder } from "@/domain/people/cast";
import type { Gender } from "@/domain/presets/gender";
import { FRAME, framesIn, holds, lookOf, LOOKS, pickFrame, putLook } from "@/domain/recipe/camera";
import { MAX_PEOPLE, newPerson, phrase, type Person, type Phrase, type Recipe } from "@/domain/recipe/recipe";
import { PERSON_ROWS } from "@/domain/recipe/rows";
import {
  BY_PHONE,
  COUNTS,
  CUES,
  denied,
  heard,
  HELD,
  isPlain,
  quiet,
  saysGender,
  several,
  takerless,
  TAKING,
  telling,
  tokens,
} from "@/domain/recipe/sort-words";
import { says } from "@/domain/recipe/versions";

export type Named = { name: string; gender: Gender };
type SortedPerson = Named & { who: string[]; look: string[]; wear: string[]; doing: string[] };
export type Sorted = {
  people: SortedPerson[];
  scene: { others: string[]; where: string[]; shot: string[]; style: string[]; extra: string[] };
  clip: { motion: string[]; speech: string[]; sound: string[] };
};

/** What the model is told. `names`: the people it may meet by name. */
export function instructions(names: readonly Named[], clip: boolean) {
  const fields = [
    '"people": a list with one entry for EACH person the idea is about, in order; "a couple" or "two friends dancing" are two entries. An entry has "name" (only a name the idea says), "gender" ("woman", "man" or "person"), "who" (age, build, job), "look" (hair, face), "wearing", "doing" (what they do, with what)',
    '"others": everybody else, who is only beside or behind them, each with what they do',
    '"where": the place',
    '"light": light, time of day, weather',
    '"seen": from where or how it is seen',
    '"style": the kind of picture',
    ...(clip
      ? [
          '"motion": what happens or moves one after the other, each a short sentence with who does it',
          '"speech": each spoken line as "the woman: the exact words"',
          '"sound": noises that are heard',
        ]
      : []),
    '"extra": anything left',
  ];
  return [
    "You sort a person's idea for a picture into fields. Answer with one JSON object and nothing else.",
    `Fields: ${fields.join("; ")}. Every field but "people", "name" and "gender" is a list of short phrases.`,
    "Use the idea's own words and its language. Put every part of the idea in exactly one field and leave nothing out. Never add a detail, a garment, a color or a person the idea does not say; an empty list is right when it says nothing.",
    ...(names.length
      ? [`People known by name: ${names.map((n) => `${n.name} (${n.gender})`).join(", ")}.`]
      : []),
    'Example: "an old man sells oranges at a market, people walking past" gives {"people":[{"gender":"man","who":["old"],"look":[],"wearing":[],"doing":["sells oranges"]}],"others":["people walking past"],"where":["at a market"],"light":[],"seen":[],"style":[],"extra":[]}',
  ].join("\n");
}

const listOf = (v: unknown): string[] => {
  const all = Array.isArray(v) ? v : [v];
  return all.flatMap((x) => (typeof x === "string" && x.trim() ? [x.trim().replace(/[.;,\s]+$/, "")] : []));
};
/** The name an entry of the answer gives, or "". */
const called = (x: unknown) => {
  const name = typeof x === "object" && x !== null && "name" in x ? x.name : "";
  return typeof name === "string" ? quiet(name) : "";
};
const sameName = (a: string, b: string) => quiet(a) === quiet(b);

/** The model's answer read against the idea, or null when it is not one. `names`: the people it was told of. */
export function readSorted(answer: string, idea: string, names: readonly Named[] = []): Sorted | null {
  let raw: unknown;
  try {
    raw = JSON.parse(/\{[\s\S]*\}/.exec(answer)?.[0] ?? "");
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const of = raw as Record<string, unknown>;
  const said = telling(idea);
  const all = tokens(idea);
  /** Made of the idea's words, and not the opposite of what it says. */
  const own = (v: unknown) =>
    listOf(v).filter((t) => {
      const words = telling(t);
      const most = words.filter((w) => heard(w, said)).length * 2 > words.length;
      return (words.length ? most : ` ${quiet(idea)} `.includes(` ${quiet(t)} `)) && !denied(t, idea);
    });
  const phone = BY_PHONE.test(idea);
  // nobody who takes the picture, and nothing it is taken with: they would be drawn into it
  const does = (v: unknown) =>
    own(v)
      .flatMap((t) => takerless(t) || [])
      .filter(
        (t) =>
          !BY_PHONE.test(t) &&
          !tokens(t).some((w) => w.startsWith("photog") || w === "selfie" || (phone && HELD.has(w))),
      );
  const seen = (v: unknown) =>
    does(v).filter(
      (t) => !tokens(t).some((w) => HELD.has(w)) && telling(t).some((w) => !TAKING.has(w)) && !isCue(t, idea),
    );
  const entries: unknown[] = Array.isArray(of.people) ? of.people : [];
  const people = entries.flatMap((x): SortedPerson[] => {
    if (typeof x !== "object" || x === null) return [];
    const p = x as Record<string, unknown>;
    const told = typeof p.name === "string" ? p.name.trim() : "";
    // the model may give "a couple" as one person of that name: who they are, not what they are called; as two of that
    // name, they are two people already
    const alone = entries.filter((y) => called(y) === quiet(told)).length === 1;
    const group = several(told) && alone ? own(told) : [];
    const name =
      !several(told) && tokens(told).length && tokens(told).every((w) => all.includes(w)) ? told : "";
    const known = names.find((n) => sameName(n.name, name));
    // the idea has to say it, or who is known by that name
    const stated = (["woman", "man"] as const).find((g) => g === p.gender && saysGender(idea, g));
    const gender = known?.gender ?? stated ?? "person";
    // "Mia laughs" of Mia is "laughs": a name goes into no prompt, and a group is said once
    const first = name || (several(told) ? told : "");
    const nameless = (ts: string[]) =>
      ts.map((t) =>
        first && t.toLowerCase().startsWith(`${first.toLowerCase()} `) ? t.slice(first.length + 1) : t,
      );
    const are = telling(group[0] ?? "");
    const who = nameless(own(p.who)).filter((t) => !are.length || telling(t).some((w) => !are.includes(w)));
    const again = who.some((t) => are.every((w) => telling(t).includes(w))); // "a young couple" says "a couple" too
    const rows = {
      who: again ? who : [...group, ...who],
      look: nameless(own(p.look)),
      wear: nameless(own(p.wearing)),
      doing: nameless(does(p.doing)),
    };
    const bare = !Object.values(rows).some((r) => r.length);
    const took = listOf(p.doing).some((t) => takerless(t) !== t); // all that was said of them: they took the picture
    if (bare && !name && (!stated || took)) return [];
    if (bare) rows.who = [gender]; // still in the picture, whatever else was lost
    return [{ name, gender, ...rows }];
  });
  const speech = listOf(of.speech).filter((t) => {
    const words = quiet(/^[^:]{1,40}:(.*)$/s.exec(t)?.[1] ?? t);
    return words !== "" && quiet(idea).includes(words); // to the letter, or not at all
  });
  const scene = {
    others: does(of.others),
    where: does(of.where),
    shot: [...seen(of.light), ...seen(of.seen)],
    style: seen(of.style),
    extra: seen(of.extra),
  };
  const clip = { motion: does(of.motion), speech, sound: own(of.sound) };
  const some = [...Object.values(scene), ...Object.values(clip)].some((r) => r.length);
  return people.length || some ? { people, scene, clip } : null;
}

/** Whether a phrase only says what a choice of the camera says: that is picked, not written. */
const isCue = (t: string, idea: string) =>
  CUES.some(([, cue]) => {
    const words = tokens(cue.exec(idea)?.[0] ?? "");
    return words.length > 0 && telling(t).every((w) => words.includes(w));
  });

function adding(ps: Phrase[], texts: readonly string[]) {
  const row = [...ps];
  for (const t of texts) if (!row.some((p) => says(p, t))) row.push(phrase(t));
  return row;
}
const untouched = (p: Person) =>
  isPlaceholder(p.name) && !p.savedId && !p.face && PERSON_ROWS.every((row) => !p[row.id].length);

/** The recipe with the sorted idea in its rows, and the words of the idea that are in none of it. Nothing there is changed
 * or taken out; whoever is named goes to the person of that name, the rest to people nobody has written about yet, then to
 * new ones. */
export function placeSorted(
  r: Recipe,
  idea: string,
  { people, scene, clip }: Sorted,
): { recipe: Recipe; missing: string[] } {
  const cast = [...r.cast];
  const others = [...scene.others];
  const taken = new Set<string>();
  for (const p of people) {
    const named = p.name && cast.find((c) => sameName(c.name, p.name));
    const free = named || cast.find((c) => untouched(c) && !taken.has(c.id));
    if (!free && cast.length >= MAX_PEOPLE) {
      others.push([p.name || `a ${p.gender}`, ...p.who, ...p.look, ...p.wear, ...p.doing].join(", "));
      continue;
    }
    const was = free || newPerson(`Person ${cast.length + 1}`);
    taken.add(was.id);
    const next = {
      ...was,
      ...(named ? {} : { gender: p.gender, name: p.name || was.name }),
      who: adding(was.who, p.who),
      look: adding(was.look, p.look),
      wear: adding(was.wear, p.wear),
      doing: adding(was.doing, p.doing),
    };
    if (free) cast[cast.indexOf(free)] = next;
    else cast.push(next);
  }
  let shot = adding(r.scene.shot, scene.shot);
  const used: string[] = []; // the words that picked something
  for (const [label, cue] of CUES) {
    const words = tokens(cue.exec(idea)?.[0] ?? "");
    const g = FRAME.find((x) => x.choices.some((c) => c.label === label));
    const c = g?.choices.find((x) => x.label === label);
    if (!words.length || !g || !c) continue;
    if (!holds(shot, g)) shot = pickFrame(shot, g, c); // what is there stays, a switched-off one too
    if (framesIn(shot, g).includes(c)) used.push(...words);
  }
  let rows = { shot, style: adding(r.scene.style, scene.style) };
  if (BY_PHONE.test(idea)) {
    const flash = tokens(idea).some((w) => w === "flash" || w === "blitz");
    if (!lookOf(rows)) rows = putLook(rows, LOOKS[flash ? 1 : 0], true);
    used.push(...HELD, ...(flash ? ["flash", "blitz"] : []));
  }
  const placed = [
    ...people.flatMap((p) => [p.name, ...p.who, ...p.look, ...p.wear, ...p.doing]),
    ...Object.values(scene).flat(),
    ...Object.values(clip).flat(),
  ].flatMap(tokens);
  const needless = (w: string) =>
    used.includes(w) ||
    TAKING.has(w) ||
    people.some((p) => isPlain(w, p.gender)) ||
    (COUNTS[w] ?? Infinity) <= people.length;
  const missing = [...new Set(telling(idea))].filter((w) => !heard(w, placed) && !needless(w));
  const recipe = {
    ...r,
    idea: "",
    cast,
    scene: {
      ...r.scene,
      ...rows,
      others: adding(r.scene.others ?? [], others),
      where: adding(r.scene.where, scene.where),
      extra: adding(r.scene.extra, scene.extra),
    },
    video: {
      ...r.video,
      motion: adding(r.video.motion, clip.motion),
      speech: adding(r.video.speech, clip.speech),
      sound: adding(r.video.sound, clip.sound),
    },
  };
  return { recipe, missing };
}
