// One choice of a group in a row of phrases, or several compared as versions of one phrase. The groups are the camera's
// (camera.ts) and a clip's moves (camera-move.ts), each told by the text.
import { phrase, type Phrase } from "@/domain/recipe/recipe";
import { sameText } from "@/domain/recipe/versions";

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

/** The row with a text compared in the group `is` knows: a version more of its phrase, or one there already taken out. When
 * that was the first, the next one of the group takes its place; the last one out takes the phrase along. */
export function compared(
  ps: Phrase[],
  is: (t: string) => boolean,
  text: string,
  same: (t: string) => boolean,
) {
  const at = ps.find((p) => p.on && is(p.t)) ?? ps.find((p) => is(p.t));
  if (!at) return [...ps, phrase(text)];
  const all = [at.t, ...at.versions];
  const has = all.some(same);
  if (has && !at.on) return ps.map((p) => (p === at ? { ...p, on: true } : p));
  const left = has ? all.filter((t) => !same(t)) : [...all, text];
  const first = left.find(is) ?? left[0]; // a version typed by hand would not be known as this group's
  if (first === undefined) return ps.filter((p) => p !== at);
  return ps.map((p) =>
    p === at ? { ...p, on: true, t: first, versions: left.filter((t) => t !== first) } : p,
  );
}

/** The phrase of the group `is` knows with its first text alone. */
export const single = (ps: Phrase[], is: (t: string) => boolean) =>
  ps.map((p) => (p.on && is(p.t) ? { ...p, versions: [] } : p));

/** What the phrase of a group that is switched on says: its text, and everything it compares. */
export const textsOf = (ps: Phrase[], is: (t: string) => boolean) => {
  const p = ps.find((x) => x.on && is(x.t));
  return p ? [p.t, ...p.versions] : [];
};
