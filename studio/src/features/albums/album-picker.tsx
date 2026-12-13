// The one folder picker, for whatever asked (albumPickAtom): every folder as an indented tree, the top level first,
// and a new folder made inside the one chosen now, which is then picked.
import { useAtom, useAtomValue } from "jotai";

import { byId, pathName, placed, tree } from "@/domain/library/albums";
import { NameForm } from "@/features/albums/name-sheet";
import { albumPickAtom, useAlbumActions } from "@/state/albums";
import { allAlbumsAtom } from "@/state/studio";
import { cn } from "@/ui/cn";
import { Sheet } from "@/ui/modal";
import { Pressable } from "@/ui/pressable";
import { Heading } from "@/ui/text";

function Row({
  label,
  depth,
  on,
  onPick,
}: {
  label: string;
  depth: number;
  on: boolean;
  onPick: () => void;
}) {
  return (
    <Pressable
      onClick={onPick}
      aria-pressed={on}
      style={{ paddingLeft: `${0.75 + depth}rem` }}
      className={cn(
        "flex min-h-11 w-full items-center gap-2 pr-3 text-left text-[13px] fine:min-h-8",
        on ? "bg-ink text-bg" : "text-muted hover:text-ink",
      )}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {on && <span className="font-mono text-[11px]">now</span>}
    </Pressable>
  );
}

export function AlbumPicker() {
  const [pick, setPick] = useAtom(albumPickAtom);
  const list = useAtomValue(allAlbumsAtom);
  const { create } = useAlbumActions();
  const value = placed(byId(list), pick?.value);
  const close = () => setPick(null);
  const choose = (album: string | undefined) => {
    pick?.onPick(album);
    close();
  };

  return (
    <Sheet open={!!pick} onClose={close} title={pick?.title ?? ""}>
      <div className="flex flex-col border border-line bg-bg">
        <Row
          label="Library (top level)"
          depth={0}
          on={value === undefined}
          onPick={() => choose(undefined)}
        />
        {tree(list, pick?.skip).map(({ album, depth }) => (
          <Row
            key={album.id}
            label={album.name}
            depth={depth + 1}
            on={album.id === value}
            onPick={() => choose(album.id)}
          />
        ))}
      </div>
      <Heading>New folder in {pathName(byId(list), value)}</Heading>
      <NameForm action="Create" onSave={(name) => void create(name, value).then((a) => choose(a.id))} />
    </Sheet>
  );
}
