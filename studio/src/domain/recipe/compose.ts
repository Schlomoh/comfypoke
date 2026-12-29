import type { Triggers } from "@/domain/looks/loras";
import { noun, nouns, type Gender } from "@/domain/presets/gender";
import { unmarkedText } from "@/domain/recipe/marked";
import { amongOthers, inUse, type Person, type Phrase, type Recipe } from "@/domain/recipe/recipe";
import { PERSON_ROWS } from "@/domain/recipe/rows";

// The prompt as deterministic sentences, as Krea 2 reads its prompt with Qwen3-VL.

export const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1);
const COUNT = ["", "one", "two", "three", "four", "five"];
const ORDINAL = ["first", "second", "third", "fourth", "fifth"];
const GENDER_WORD = /\b(woman|women|man|men|person|people|girl|boy|lady|guy|female|male)\b/i;
export const and = (xs: string[]) =>
  xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1);
export const article = (s: string) =>
  /^(a|an|the|one|two)\b/i.test(s) ? s : (/^[aeiou]/i.test(s) ? "an " : "a ") + s;

export function place(p: Person) {
  const side =
    p.side.length === 3
      ? "across the frame"
      : p.side.map((s) => (s === "center" ? "in the center" : `on the ${s}`)).join(" and ");
  const depth = { back: "in the background", front: "in the foreground", auto: "" }[p.depth];
  return [depth, side].filter(Boolean).join(" ");
}

/** "Two women and a man." */
function headcount(people: Person[]) {
  const by = (["woman", "man", "person"] as Gender[])
    .map((g) => [g, people.filter((p) => p.gender === g).length] as const)
    .filter(([, n]) => n);
  return cap(and(by.map(([g, n]) => (n === 1 ? article(noun(g)) : `${COUNT[n]} ${nouns(g)}`)))) + ".";
}

/** What reference images show, by the names H3 has for them (references.ts), to say of people and scene in passing. */
export type Labels = {
  person: Record<string, string>; // by id in the cast, as is what they wear
  wear: Record<string, string>;
  place: string | null;
  objects: string[];
};
export const NO_LABELS: Labels = { person: {}, wear: {}, place: null, objects: [] };

/** How the prompt tells one person from the others: the man, the woman on the left, the second woman. */
export function reference(p: Person, people: Person[]) {
  const same = people.filter((c) => c.gender === p.gender);
  const n = noun(p.gender);
  if (same.length === 1) return `the ${n}`;
  const side = p.side.length === 1 ? p.side[0] : null;
  if (side && same.filter((c) => c.side.length === 1 && c.side[0] === side).length === 1)
    return side === "center" ? `the ${n} in the center` : `the ${n} on the ${side}`;
  return `the ${ORDINAL[same.indexOf(p)]} ${n}`;
}

/** What one person does, said of another: "them" and "their" become that person, or that person follows. */
export const onto = (text: string, b: string) =>
  /\b(them|their)\b/i.test(text)
    ? text.replace(/\btheir\b/gi, `${b}'s`).replace(/\bthem\b/gi, b)
    : `${text} ${b}`;

export const verbatim = (t: string) => t.trim().replace(/[\s.,;]+$/, ""); // case can matter to a LoRA

/** "woman, in her thirties with red hair, wearing a coat": the gender said once, unless a phrase says it. */
function person(gender: Gender, who: string[], look: string[], wear: string[]) {
  const all = who.some((t) => GENDER_WORD.test(t)) ? who : [noun(gender), ...who];
  const hair = look.length ? ` with ${and(look)}` : "";
  return [all.join(", ") + hair, wear.length && `wearing ${and(wear)}`].filter(Boolean).join(", ");
}

/** Who they are, without a word for one person before it: "a young couple", "four friends", "ein Paar". */
const GROUP =
  /^(?:an?|the|two|three|four|five|ein|das|die|zwei|drei|vier|fünf) (?:\p{L}+ )?(?:couple|pair(?! of)|friends|sisters|brothers|siblings|twins|kids|children|paar|freunde|freundinnen|frauen|männer|schwestern|brüder|geschwister|zwillinge|kinder)(?![\p{L}'’])/iu;
const JOINS = /^(in|of|with|from)\b/i;
const PLACED =
  /^(in|on|at|by|near|under|over|above|below|beneath|inside|outside|behind|beside|between|among|against|around|along|across|through|next to|im|am|auf|bei|beim|an de[rmn]|an eine[rmn]|vor|hinter|neben|zwischen|unter|über)\b/i;
const begins = (how: RegExp, t: string) => how.test(unmarkedText(t));
const WEARS: Record<Gender, string> = { woman: "She wears", man: "He wears", person: "They wear" };

/** As Who names them, whatever the switch says: "an old man" wears it as a he, "two women" as a they. */
function wears(gender: Gender, who: string[]) {
  const named = GENDER_WORD.exec(who.join(" "))?.[1].toLowerCase();
  if (!named) return WEARS[gender];
  if (/^(women|men|people|person)$/.test(named)) return WEARS.person;
  return /^(man|boy|guy|male)$/.test(named) ? WEARS.man : WEARS.woman;
}

/** The same as sentences of their own: "a woman in her thirties with red hair, laughing. She wears a coat". */
function told(
  gender: Gender,
  who: string[],
  look: string[],
  { wear, doing }: Record<"wear" | "doing", string[]>,
) {
  const all = who.some((t) => GENDER_WORD.test(t) || GROUP.test(t)) ? who : [noun(gender), ...who];
  const is = all.reduce((said, t) => said + (begins(JOINS, t) ? " " : ", ") + t);
  const first = [is + (look.length ? ` with ${and(look)}` : ""), ...doing].join(", ");
  return [first, wear.length && `${wears(gender, who)} ${and(wear)}`].filter(Boolean).join(". ");
}

const clean = (ps: Phrase[]) =>
  ps
    .filter((p) => p.on && p.t.trim())
    .map((p) => verbatim(p.t))
    .filter(Boolean);

/**
 * A person as an edit keeps them: Who, Look and Wearing, never Doing (the pose is the image's). `wear` stands in for
 * the Wearing row when given (an outfit being dressed). Empty when nothing is written.
 */
export function portrait(p: Person, wear?: string[], lead: string[] = []) {
  const [who, look, worn] = [[...lead.map(verbatim), ...clean(p.who)], clean(p.look), wear ?? clean(p.wear)];
  if (!who.length && !look.length && !worn.length) return "";
  return cap(article(person(p.gender, who, look, worn))) + ".";
}

export type Pick = (p: Phrase) => string;
export const asWritten: Pick = (p) => p.t;
/** A row's phrases as sent, without what ends them. */
export const chosen = (ps: Phrase[], pick: Pick) =>
  ps.filter((p) => p.on && p.t.trim()).map((p) => verbatim(pick(p)));
export const sentences = (ps: Phrase[], pick: Pick) =>
  chosen(ps, pick)
    .filter(Boolean)
    .map((s) => cap(s) + ".");

/** The prompt as an image model reads it. pick gives the text for a phrase: its own, or one of its versions. The stack's
 * own trigger words lead it; a character's start that person's description. A clip's says what moves after the picture, or
 * instead of it when it starts from an image, where every trigger word leads as nobody is described; what else H3 reads is
 * put around it in script.ts. */
export function compose(r: Recipe, triggers: Triggers, pick: Pick = asWritten, labels: Labels = NO_LABELS) {
  const uses = inUse(r);
  const words = [...triggers.lead, ...Object.values(triggers.of).flat()];
  const picture = uses.picture
    ? pictureOf(r, triggers, pick, labels)
    : words.map((t) => verbatim(t) + ".").join(" ");
  const motion = uses.rows ? sentences(r.video.motion, pick) : [];
  return [picture, ...motion].filter(Boolean).join(" ");
}

/** The people the prompt describes: those with something written, or something to do with another; a tab just added is
 * nobody yet. A person or an outfit a reference shows is enough. */
export function describedIn(r: Recipe, pick: Pick, labels: Labels = NO_LABELS) {
  const on = (ps: Phrase[]) => chosen(ps, pick).length > 0;
  const here = new Set(r.cast.map((c) => c.id));
  const acts = r.together.filter((i) => here.has(i.from) && here.has(i.to) && on([i]));
  const described = r.cast.filter(
    (c) =>
      (r.wording === 2 && c.face) ||
      labels.person[c.id] ||
      labels.wear[c.id] ||
      PERSON_ROWS.some((row) => on(c[row.id])) ||
      acts.some((i) => i.from === c.id || i.to === c.id),
  );
  return { acts, described };
}

function pictureOf(r: Recipe, triggers: Triggers, pick: Pick, labels: Labels) {
  const on = (ps: Phrase[]) => chosen(ps, pick);
  const now = r.wording === 2;
  const { acts, described } = describedIn(r, pick, labels);
  const many = described.length > 1;
  const placed = many || amongOthers(r);
  const people = described.map((c) => {
    const own = c.savedId ? (triggers.of[c.savedId] ?? []).map(verbatim) : [];
    const doing = on(c.doing).filter(Boolean); // a version of only punctuation says nothing
    const outfit = labels.wear[c.id] ? [`the outfit of ${labels.wear[c.id]}`] : [];
    const [who, look, wear] = [[...own, ...on(c.who)], on(c.look), [...outfit, ...on(c.wear)]];
    const said = now
      ? told(c.gender, who, look, { wear, doing })
      : [person(c.gender, who, look, wear), ...doing].join(", ");
    const as = labels.person[c.id];
    const body = `${as ? `${as}, ` : ""}${now && GROUP.test(said) ? said : article(said)}`;
    const where = placed ? place(c) : "";
    return cap(where ? `${where}, ${body}` : body) + ".";
  });
  const ref = (id: string) => {
    const p = described.find((c) => c.id === id);
    return p && (labels.person[id] ?? reference(p, described));
  };
  const together = acts.flatMap((i) => {
    const [a, b, [t]] = [ref(i.from), ref(i.to), on([i])];
    return a && b && t ? [cap(`${a} ${onto(t, b)}`) + "."] : [];
  });
  const others = sentences(r.scene.others ?? [], pick);
  const where = on(r.scene.where).join(", ");
  const at = now && begins(PLACED, where); // it says its own "by" or "on"
  const there = at ? cap(where) : `In ${article(where)}`;
  const scene = [
    labels.place ? `In ${labels.place}${where && `, ${at ? where : article(where)}`}.` : where && `${there}.`,
    ...labels.objects.map((o) => `${o} is in the scene.`),
  ];
  const [shot, style] = [on(r.scene.shot).join(", "), on(r.scene.style).join(", ")];
  const view = (now ? [[style, shot].filter(Boolean).join(", ")] : [shot, style])
    .filter(Boolean)
    .map((s) => cap(s) + ".");
  const extra = on(r.scene.extra).map((s) => cap(s) + ".");
  const lead = triggers.lead.map((t) => verbatim(t) + ".");
  const count = many && !others.length && !r.idea?.trim() ? headcount(described) : ""; // with others there it would miscount
  const idea = r.idea?.trim() ? [cap(verbatim(r.idea)) + "."] : [];
  const shown = [...idea, count, ...people, ...together, ...others];
  return (
    now ? [...lead, ...view, ...shown, ...scene, ...extra] : [...lead, ...shown, ...scene, ...view, ...extra]
  )
    .filter(Boolean)
    .join(" ");
}
