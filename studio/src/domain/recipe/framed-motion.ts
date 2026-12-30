// What framing a clip's start puts into its Motion row (features/frame/reframe.tsx): the camera's move and what has happened by
// the end; that read backwards, taken out, and undone.
import { moveOf, movesIn, sayMove, type Move } from "@/domain/recipe/camera-move";
import { phrase, type Phrase } from "@/domain/recipe/recipe";
import { sameText, valuesOf } from "@/domain/recipe/versions";

const BY_THE_END = "by the end, ";
/** A phrase as framing puts it there: its id says how it read. */
const framed = (t: string): Phrase => ({ ...phrase(t), id: `pair:${crypto.randomUUID()}:${t}` });
const said = (p: Phrase) => p.id.split(":").slice(2).join(":");
/** Whether a phrase is still framing's: nobody changed it, but for a move's size and speed. */
function isFramed(p: Phrase) {
  if (!p.id.startsWith("pair:") || p.versions.length) return false;
  const [was, now] = [moveOf(said(p)), moveOf(p.t)];
  return said(p) === p.t || (!!was && was.verb === now?.verb && was.toward === now.toward);
}
export const withoutFramed = (row: Phrase[]) => row.filter((p) => !isFramed(p));

/** The row with what was framed in place of what was framed before: no move beside one picked, nothing said twice. */
export function withFramed(row: Phrase[], { move, different }: { move: Move | null; different: string }) {
  const kept = withoutFramed(row);
  const there = kept.filter((p) => p.on).flatMap(valuesOf);
  const change = different.trim();
  const ours = [
    ...(move && !movesIn(kept).length ? [sayMove(move)] : []),
    ...(change ? [`${BY_THE_END}${change}`] : []),
  ];
  return [...kept, ...ours.filter((t) => !there.some((x) => sameText(x, t))).map((t) => framed(t))];
}

const BACK: Readonly<Record<string, string>> = Object.fromEntries(
  [
    ["pushes in", "pulls out"],
    ["pans left", "pans right"],
    ["tilts up", "tilts down"],
  ].flatMap(([a, b]) => [
    [a, b],
    [b, a],
  ]),
);
/** What was framed read the other way: the move goes back, and what was so by the end is now so at the start. */
export const backwards = (row: Phrase[]) =>
  row.flatMap((p) => {
    if (!isFramed(p)) return p;
    const move = moveOf(p.t);
    if (!move) return [];
    const back = sayMove({ ...move, toward: undefined, verb: BACK[move.verb] ?? move.verb });
    return { ...framed(back), on: p.on };
  });

const same = (a: Phrase, b: Phrase) =>
  a.id === b.id && a.t === b.t && a.on === b.on && a.versions.join("\n") === b.versions.join("\n");

const isMove = (p: Phrase) => p.on && !!moveOf(p.t);
/** The row undone: as it was `before`, with what was changed, added or taken out since it was `made`. A move picked since takes
 * the place of those that framing took out. */
export function motionBack(now: Phrase[], before: Phrase[], made: Phrase[]) {
  const had = new Set(before.map((p) => p.id));
  const there = new Set(now.map((p) => p.id));
  const gone = new Set(made.filter((m) => !there.has(m.id)).map((m) => m.id));
  const since = now.filter((p) => !made.some((m) => same(m, p)) && (had.has(p.id) || !isFramed(p)));
  const added = since.filter((p) => !had.has(p.id));
  const picked = since.some(isMove);
  const row = before.flatMap((p) => {
    if (gone.has(p.id)) return [];
    if (!picked || there.has(p.id) || !isMove(p)) return since.find((x) => x.id === p.id) ?? p;
    const at = added.findIndex(isMove);
    return at === -1 ? [] : added.splice(at, 1);
  });
  return [...row, ...added];
}
