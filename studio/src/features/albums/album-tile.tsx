// A folder in the library grid: its newest image as the cover, dimmed, with its name and how many images are in it,
// folders inside included. "→ here" marks the one new renders go into.
import { useThumb } from "@/data/db/renders";
import type { Album } from "@/domain/library/albums";
import type { Render } from "@/domain/library/render";
import { Pressable } from "@/ui/pressable";

function Cover({ id }: { id: string }) {
  const url = useThumb(id);
  return url ? <img src={url} alt="" loading="lazy" className="size-full object-cover opacity-40" /> : null;
}

export function AlbumTile({
  album,
  count,
  cover,
  current,
  onOpen,
}: {
  album: Album;
  count: number;
  cover?: Render;
  current: boolean;
  onOpen: () => void;
}) {
  return (
    <Pressable
      onClick={onOpen}
      aria-label={`Folder ${album.name}, ${count} images`}
      className="relative aspect-square overflow-hidden bg-panel"
    >
      {cover && <Cover id={cover.id} />}
      <span aria-hidden className="absolute top-1.5 left-2 font-mono text-[15px] leading-none text-ink">
        ▤
      </span>
      {current && (
        <span className="absolute top-0 right-0 bg-ink px-1 font-mono text-[10px] leading-4 text-bg">
          → here
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 flex gap-1.5 bg-bg/85 px-1.5 py-1 text-left text-xs">
        <span className="min-w-0 flex-1 truncate text-ink">{album.name}</span>
        <span className="font-mono text-[11px] text-faint tabular-nums">{count}</span>
      </span>
    </Pressable>
  );
}
