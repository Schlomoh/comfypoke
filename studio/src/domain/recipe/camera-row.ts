// One choice of a group in a row of phrases, or several compared as versions of one phrase. The groups are the camera's
// (camera.ts) and a clip's moves (camera-move.ts), each told by the text.
import { phrase, type Phrase } from "@/domain/recipe/recipe";
import { sameText, valuesOf } from "@/domain/recipe/versions";

/** The row with one phrase out of those `is` knows that are switched on: the new text in the first one's place, versions kept,
 * or with none there after the rest. The one already picked goes. With none on, one that is off comes back on; beside one that
 * is on, those that are off stay as they are. */
export function swap(ps: Phrase[], is: (t: string) => boolean, text: string, same: (t: string) => boolean) {
  const on = ps.filter((p) => p.on && is(p.t));
  const was = on.at(0) ?? ps.find((p) => is(p.t));
  if (!was) return [...ps, phrase(text)];
  const rest = ps.filter((p) => p === was || !on.includes(p));
  if (same(was.t) && was.on) return rest.filter((p) => p !== was);
  const put = { ...was, on: true, t: text, versions: was.versions.filter((v) => !sameText(v, text)) };
  return rest.map((p) => (p === was ? put : p));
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
/** Whether the group is compared as it goes into the prompt: more than one text is switched on, or with none on, a phrase
 * that is off has versions, which come back with it. */
export const comparing = (ps: Phrase[], is: Is) =>
  ps.some((p) => p.on && is(p.t)) ? textsOf(ps, is).length > 1 : compares(ps, is);
/** Whether a phrase of the group has versions, switched off or not. */
export const compares = (ps: Phrase[], is: Is) => ps.some((p) => is(p.t) && valuesOf(p).length > 1);

/** The group `is` knows with one text again, the first it is switched on for. */
export function single(ps: Phrase[], is: Is) {
  const on = ps.filter((p) => p.on && is(p.t));
  return ps
    .filter((p) => p === on[0] || !on.includes(p))
    .map((p) => (p === on[0] && p.versions.length ? { ...p, versions: [] } : p));
}

/** The group `is` knows as it was before, whatever became of it since; the rest of the row stays as it is by now. */
export function restored(now: Phrase[], before: Phrase[], is: Is) {
  const was = before.filter((p) => is(p.t));
  const ids = new Set(was.map((p) => p.id));
  const mine = (p: Phrase) => is(p.t) || ids.has(p.id);
  const at = now.findIndex(mine);
  if (at === -1) return [...now, ...was];
  return now.flatMap((p, i) => {
    if (i === at) return was;
    return mine(p) ? [] : [p];
  });
}
