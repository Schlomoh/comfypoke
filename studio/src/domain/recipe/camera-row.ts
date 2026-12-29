// One choice of a group in a row of phrases, or several compared as versions of one phrase. The groups are the camera's
// (camera.ts) and a clip's moves (camera-move.ts), each told by the text.
import { phrase, type Phrase } from "@/domain/recipe/recipe";
import { sameText, valuesOf } from "@/domain/recipe/versions";

/** The row with one phrase out of those `is` knows: the new text in the first one's place, versions kept, or with none
 * there after the rest. The one already picked goes; switched off, it comes back on. */
export function swap(ps: Phrase[], is: (t: string) => boolean, text: string, same: (t: string) => boolean) {
  const at = ps.findIndex((p) => is(p.t));
  if (at === -1) return [...ps, phrase(text)];
  const was = ps[at];
  const rest = ps.filter((p, i) => i !== at && !is(p.t));
  if (same(was.t) && was.on) return rest;
  const put = { ...was, on: true, t: text, versions: was.versions.filter((v) => !sameText(v, text)) };
  const before = ps.slice(0, at).filter((p) => !is(p.t)).length;
  return [...rest.slice(0, before), put, ...rest.slice(before)];
}

type Is = (t: string) => boolean;

/** The row with a text compared in the group `is` knows: a version more of its phrase, or one there already taken out. When
 * that was the first, the next one of the group takes its place; the last one out takes the phrase along. Several phrases
 * of the group that are switched on become the versions of the first: each is a render of its own from then on. */
export function compared(ps: Phrase[], is: Is, text: string, same: Is) {
  const on = ps.filter((p) => p.on && is(p.t));
  const at = on.at(0) ?? ps.find((p) => is(p.t));
  if (!at) return [...ps, phrase(text)];
  const all = on.length ? textsOf(ps, is) : valuesOf(at);
  const has = all.some(same);
  if (has && !at.on) return ps.map((p) => (p === at ? { ...p, on: true } : p));
  const left = has ? all.filter((t) => !same(t)) : [...all, text];
  const first = left.find(is) ?? left.at(0); // a version typed by hand would not be known as this group's
  const rest = ps.filter((p) => p === at || !on.includes(p));
  if (first === undefined) return rest.filter((p) => p !== at);
  return rest.map((p) =>
    p === at ? { ...p, on: true, t: first, versions: left.filter((t) => t !== first) } : p,
  );
}

/** What a group is switched on for: its phrases' texts and everything they compare, each once. */
export const textsOf = (ps: Phrase[], is: Is) => {
  const all = ps.filter((p) => p.on && is(p.t)).flatMap(valuesOf);
  return all.filter((t, i) => all.findIndex((x) => sameText(x, t)) === i);
};
/** Whether a phrase of the group has versions, switched off or not. */
export const compares = (ps: Phrase[], is: Is) => ps.some((p) => is(p.t) && valuesOf(p).length > 1);

/** The phrases of the group `is` knows with their first text alone. */
export const single = (ps: Phrase[], is: Is) =>
  ps.map((p) => (p.on && is(p.t) && p.versions.length ? { ...p, versions: [] } : p));

/** `single` undone, over what was changed since: the versions come back beside the text there now, and a phrase that is
 * gone comes back whole. */
export function comparedAgain(now: Phrase[], before: Phrase[], one: (ps: Phrase[]) => Phrase[]) {
  const alone = one(before);
  const lost = before.filter((p, i) => alone[i] !== p);
  const back = now.map((p) => {
    const was = lost.find((l) => l.id === p.id);
    return was ? { ...p, versions: valuesOf(was).filter((t) => !sameText(t, p.t)) } : p;
  });
  return [...back, ...lost.filter((l) => !now.some((p) => p.id === l.id))];
}
