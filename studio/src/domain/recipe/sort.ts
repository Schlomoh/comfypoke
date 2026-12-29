// Sort it out: an idea in the user's own words, put into the recipe's rows by a small language model on the worker
// (graphs/write.py). It is told what to do here and not trusted: a phrase that is not made of the idea's words is left out,
// what found no place is said, and what it is taken with (selfie, phone, from above) is told from the words by code.
import { isPlaceholder } from "@/domain/people/cast";
import type { Gender } from "@/domain/presets/gender";
import { FRAME, lookOf, LOOKS, pickFrame, pickedIn, putLook } from "@/domain/recipe/camera";
import { MAX_PEOPLE, newPerson, phrase, type Person, type Phrase, type Recipe } from "@/domain/recipe/recipe";
import { PERSON_ROWS } from "@/domain/recipe/rows";
import { says } from "@/domain/recipe/versions";

type Named = { name: string; gender: Gender };
type SortedPerson = Named & { who: string[]; look: string[]; wear: string[]; doing: string[] };
export type Sorted = {
  people: SortedPerson[];
  scene: { others: string[]; where: string[]; shot: string[]; style: string[]; extra: string[] };
  clip: { motion: string[]; speech: string[]; sound: string[] };
  missing: string[]; // words of the idea that are in none of it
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

const FILLER = new Set(
  "the and with for from that this her his their its are was were being has have had who she him they them one some very into onto over under while then there where when what der die das und mit ein eine einen einem einer von aus auf bei ist sind".split(
    " ",
  ),
);
const tokens = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const telling = (t: string) => tokens(t).filter((w) => w.length > 2 && !FILLER.has(w));
/** "laughs" and "laughing", "sells" and "selling": the same as far as this goes. */
const alike = (a: string, b: string) =>
  a === b || (a.length > 3 && b.length > 3 && a.slice(0, 4) === b.slice(0, 4));
const heard = (w: string, among: readonly string[]) => among.some((x) => alike(w, x));

const listOf = (v: unknown): string[] => {
  const all = Array.isArray(v) ? v : [v];
  return all.flatMap((x) => (typeof x === "string" && x.trim() ? [x.trim().replace(/[.;,\s]+$/, "")] : []));
};
const GENDERED: readonly [Gender, RegExp][] = [
  [
    "woman",
    /\b(woman|women|girl|lady|she|her|female|mother|sister|daughter|wife|girlfriend|bride|frau|sie)\b/i,
  ],
  ["man", /\b(man|men|boy|guy|he|his|him|male|father|brother|son|husband|boyfriend|groom|mann|er)\b/i],
];
/** Words about taking the picture: they are what the camera's choices and looks are told from. */
const TAKING =
  /^(photo|photograph|photographed|picture|image|shot|taken|filmed|video|clip|camera|phone|iphone|smartphone|selfie|snapshot)$/;
const HELD = /^(camera|phone|iphone|smartphone)$/;
const CUES: readonly [string, RegExp][] = [
  ["Selfie", /\bselfie\b/i],
  ["Mirror", /\bin (a|the) mirror\b|\bmirror (selfie|photo|picture|shot)\b/i],
  ["Unnoticed", /\b(candid|unnoticed)\b/i],
  ["Own eyes", /\b(pov|first[- ]person|point of view)\b/i],
  ["Detail", /\bextreme close[- ]?up\b/i],
  ["Face", /(?<!extreme )\bclose[- ]?up\b/i],
  ["Waist up", /\bwaist[- ]up\b/i],
  ["Full body", /\bfull[- ]body\b/i],
  ["Wide", /\bwide shot\b/i],
  ["From below", /\b(low angle|from below)\b/i],
  ["From above", /\b(high angle|from above)\b/i],
  ["Overhead", /\b(overhead|bird'?s[- ]eye)\b/i],
  ["Behind", /\bfrom behind\b/i],
  ["Tilted", /\btilted\b/i],
  ["Soft background", /\b(blurred|blurry|soft) background\b|\bbokeh\b/i],
];
const BY_PHONE =
  /\b(filmed|shot|taken|photo|picture|captured|recorded)\b[^.,;]{0,20}\b(i?phone|smartphone)\b|\b(i?phone|smartphone)[- ](photo|picture|shot|video|clip|capture|snapshot)\b/i;

/** The model's answer read against the idea, or null when it is not one. */
export function readSorted(answer: string, idea: string): Sorted | null {
  let raw: unknown;
  try {
    raw = JSON.parse(/\{[\s\S]*\}/.exec(answer)?.[0] ?? "");
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const of = raw as Record<string, unknown>;
  const said = telling(idea);
  const own = (v: unknown) =>
    listOf(v).filter((t) => {
      const words = telling(t);
      return words.length > 0 && words.filter((w) => heard(w, said)).length * 2 > words.length;
    });
  // nobody who takes the picture, and nothing it is taken with: they would be drawn into it
  const seen = (v: unknown) =>
    own(v).filter((t) => !tokens(t).some((w) => TAKING.test(w) || w.startsWith("photog")));
  const phone = BY_PHONE.test(idea);
  /** What people do: one may well hold a phone or a camera, unless it is the one this is taken with. */
  const does = (v: unknown) =>
    own(v).filter((t) => !tokens(t).some((w) => TAKING.test(w) && (phone || !HELD.test(w))));
  const gendered = GENDERED.filter(([, word]) => word.test(idea)).map(([g]) => g);
  const people = (Array.isArray(of.people) ? of.people : []).flatMap((x): SortedPerson[] => {
    if (typeof x !== "object" || x === null) return [];
    const p = x as Record<string, unknown>;
    const name =
      typeof p.name === "string" && heard(p.name.trim().toLowerCase(), tokens(idea)) ? p.name.trim() : "";
    const gender = gendered.find((g) => g === p.gender) ?? "person"; // the idea has to say it
    // "Mia laughs" of Mia is "laughs": a name goes into no prompt
    const nameless = (ts: string[]) =>
      ts.map((t) =>
        name && t.toLowerCase().startsWith(`${name.toLowerCase()} `) ? t.slice(name.length + 1) : t,
      );
    const rows = {
      who: nameless(own(p.who)),
      look: nameless(own(p.look)),
      wear: nameless(own(p.wearing)),
      doing: nameless(does(p.doing)),
    };
    return name || Object.values(rows).some((r) => r.length) ? [{ name, gender, ...rows }] : [];
  });
  const quiet = (t: string) => tokens(t).join(" ");
  const speech = listOf(of.speech).filter((t) => {
    const words = quiet(/^[^:]{1,40}:(.*)$/s.exec(t)?.[1] ?? t);
    return words !== "" && quiet(idea).includes(words); // to the letter, or not at all
  });
  const scene = {
    others: does(of.others),
    where: own(of.where),
    shot: [...seen(of.light), ...seen(of.seen)],
    style: seen(of.style),
    extra: seen(of.extra),
  };
  const clip = { motion: own(of.motion), speech, sound: own(of.sound) };
  if (!people.length && ![...Object.values(scene), ...Object.values(clip)].some((r) => r.length)) return null;
  const cues = new Set(
    CUES.filter(([, cue]) => cue.test(idea)).flatMap(([, cue]) => tokens(cue.exec(idea)?.[0] ?? "")),
  );
  const placed = [
    ...people.flatMap((p) => [p.name, p.gender, ...p.who, ...p.look, ...p.wear, ...p.doing]),
    ...Object.values(scene).flat(),
    ...Object.values(clip).flat(),
  ].flatMap(tokens);
  const missing = [...new Set(said)].filter(
    (w) => !heard(w, placed) && !cues.has(w) && !TAKING.test(w) && !GENDERED.some(([, g]) => g.test(w)),
  );
  return { people, scene, clip, missing };
}

function adding(ps: Phrase[], texts: readonly string[]) {
  const row = [...ps];
  for (const t of texts) if (!row.some((p) => says(p, t))) row.push(phrase(t));
  return row;
}
const untouched = (p: Person) =>
  isPlaceholder(p.name) && !p.savedId && !p.face && PERSON_ROWS.every((row) => !p[row.id].length);

/** The recipe with the sorted idea in its rows. Nothing there is changed or taken out; whoever is named goes to the person
 * of that name, the rest to people nobody has written about yet, then to new ones. */
export function placeSorted(r: Recipe, idea: string, { people, scene, clip }: Sorted): Recipe {
  const cast = [...r.cast];
  const others = [...scene.others];
  const taken = new Set<string>();
  for (const p of people) {
    const named = p.name && cast.find((c) => c.name.trim().toLowerCase() === p.name.toLowerCase());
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
  let rows = { shot: adding(r.scene.shot, scene.shot), style: adding(r.scene.style, scene.style) };
  for (const [label, cue] of CUES)
    for (const g of FRAME)
      for (const c of g.choices)
        if (c.label === label && cue.test(idea) && !pickedIn(rows.shot, g))
          rows = { ...rows, shot: pickFrame(rows.shot, g, c) };
  const flash = /\bflash\b/i.test(idea);
  if (BY_PHONE.test(idea) && !lookOf(rows)) rows = putLook(rows, LOOKS[flash ? 1 : 0], true);
  return {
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
}
