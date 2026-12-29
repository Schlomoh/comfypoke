// The library's filter as one line of chips that scrolls sideways: ★, images or clips once there are both, then characters, what is picked first, and × to
// clear them. All must hold at once, within the folder shown (album-bar.tsx). With any on, a line under it says how
// many of the workspace's images show.
import { useAtomValue, useSetAtom } from "jotai";

import { isPicture } from "@/domain/library/render";
import {
  bestCountAtom,
  characterNamesAtom,
  filterAtom,
  libraryFilterAtom,
  rendersAtom,
  shownAtom,
} from "@/state/studio";
import { Chip } from "@/ui/chip";
import { Note } from "@/ui/text";

type Item = { key: string; label: string; on: boolean; toggle: () => void };
const pickedFirst = (xs: Item[]) => [...xs.filter((x) => x.on), ...xs.filter((x) => !x.on)];

export function FilterBar() {
  const setFilter = useSetAtom(filterAtom);
  const f = useAtomValue(libraryFilterAtom);
  const names = useAtomValue(characterNamesAtom);
  const bestCount = useAtomValue(bestCountAtom);
  const shown = useAtomValue(shownAtom).length;
  const total = useAtomValue(rendersAtom)?.length ?? 0;
  const clips = (useAtomValue(rendersAtom) ?? []).some((r) => !isPicture(r));
  const any = f.best || !!f.character || !!f.kind;
  const kinds = [
    ["image", "Images"],
    ["clip", "Clips"],
  ] as const;

  const items: Item[] = [
    { key: "best", label: `★ ${bestCount}`, on: f.best, toggle: () => setFilter({ ...f, best: !f.best }) },
    ...(clips
      ? kinds.map(([kind, label]) => ({
          key: `k:${kind}`,
          label,
          on: f.kind === kind,
          toggle: () => setFilter({ ...f, kind: f.kind === kind ? "" : kind }),
        }))
      : []),
    ...pickedFirst(
      names.map((n) => ({
        key: `c:${n}`,
        label: n,
        on: f.character === n,
        toggle: () => setFilter({ ...f, character: f.character === n ? "" : n }),
      })),
    ),
  ];

  return (
    <>
      <div className="-mx-4 flex [scrollbar-width:none] items-center gap-1.5 overflow-x-auto overscroll-x-contain px-4">
        {any && (
          <Chip
            tone="add"
            onClick={() => setFilter({ ...f, best: false, character: "", kind: "" })}
            className="shrink-0"
            aria-label="Clear the filter"
          >
            ×
          </Chip>
        )}
        {items.map((x) => (
          <Chip
            key={x.key}
            tone={x.on ? "picked" : "quiet"}
            aria-pressed={x.on}
            onClick={x.toggle}
            className="shrink-0 whitespace-nowrap"
          >
            {x.label}
          </Chip>
        ))}
      </div>
      {any && (
        <Note>
          {shown} of {total} shown
        </Note>
      )}
    </>
  );
}
