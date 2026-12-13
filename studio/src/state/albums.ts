// The library's folders (domain/library/albums.ts) as the studio changes them: images moved with their stacks (with Undo),
// albums made, renamed, moved and deleted, the album new renders go into, and the one picker every "move to" opens.
import { atom, useStore } from "jotai";
import { useEffect } from "react";

import { putAlbum, removeAlbum, useAlbums } from "@/data/db/albums";
import { updateRender } from "@/data/db/renders";
import { useSpace, type Space } from "@/data/db/space";
import { byId, emptied, moving, pathName, placed, within, type Album } from "@/domain/library/albums";
import type { Render } from "@/domain/library/render";
import { albumsAtom, allAlbumsAtom, filterAtom, recipeAtom, rendersAtom } from "@/state/studio";
import { notify } from "@/ui/notify";

/** What the album picker is choosing for: `value` is the album chosen now (undefined: the top level), `skip` what
 * cannot be chosen (an album and what is inside it, when moving it). */
export type AlbumPick = {
  title: string;
  value?: string;
  skip?: ReadonlySet<string>;
  onPick: (album: string | undefined) => void;
};
/** The picker on screen; null when it is closed (features/albums/album-picker.tsx). */
export const albumPickAtom = atom<AlbumPick | null>(null);

/** Mounted once, by the studio. */
export function useAlbumsSync() {
  const store = useStore();
  const albums = useAlbums();
  useEffect(() => store.set(albumsAtom, albums), [store, albums]);
}

const plural = (n: number) => (n === 1 ? "1 image" : `${n} images`);

export async function createAlbum(space: Space, name: string, parent: string | undefined) {
  const a: Album = { id: crypto.randomUUID(), name, parent, createdAt: Date.now() };
  await putAlbum(space, a);
  return a;
}

export function useAlbumActions() {
  const store = useStore();
  const space = useSpace();
  const all = () => store.get(rendersAtom) ?? [];
  const albums = () => store.get(allAlbumsAtom);
  const pick = (p: AlbumPick) => store.set(albumPickAtom, p);

  /** The images, each with its whole stack, into `album`; Undo puts each back where it was. */
  const moveImages = async (rs: readonly Render[], album: string | undefined) => {
    const everything = all();
    const ids = moving(
      everything,
      rs.map((r) => r.id),
    );
    const before = new Map(everything.filter((r) => ids.has(r.id)).map((r) => [r.id, r.album]));
    for (const id of ids) await updateRender(space, id, (r) => ({ ...r, album }));
    const extra = ids.size - rs.length;
    notify(
      `Moved ${plural(rs.length)}${extra > 0 ? ` with ${extra} made from them` : ""} to ${pathName(byId(albums()), album)}`,
      {
        action: {
          label: "Undo",
          run: () => {
            for (const [id, was] of before) void updateRender(space, id, (r) => ({ ...r, album: was }));
          },
        },
      },
    );
  };

  /** Opens the picker to move these images; `done` runs once they are moved. */
  const moveTo = (rs: readonly Render[], done?: () => void) => {
    const here = new Set(rs.map((r) => placed(byId(albums()), r.album)));
    pick({
      title: `Move ${plural(rs.length)} to`,
      value: here.size === 1 ? [...here][0] : undefined,
      onPick: (album) => void moveImages(rs, album).finally(() => done?.()),
    });
  };

  /** Where new renders go, set in the recipe so it stays with the workspace's draft. */
  const workIn = (album: string | undefined) => store.set(recipeAtom, (r) => ({ ...r, album }));
  const chooseWorkIn = () =>
    pick({ title: "New renders go into", value: store.get(recipeAtom).album, onPick: workIn });

  const rename = (a: Album, name: string) => void putAlbum(space, { ...a, name });
  const relocate = (a: Album) =>
    pick({
      title: `Move “${a.name}” into`,
      value: a.parent,
      skip: within(albums(), a.id),
      onPick: (parent) => void putAlbum(space, { ...a, parent }),
    });

  /** After asking; what was in it moves up one level. True when deleted. */
  const remove = async (a: Album) => {
    const change = emptied(albums(), all(), a.id);
    const what = [
      change.images.length && plural(change.images.length),
      change.albums.length && `${change.albums.length} folder${change.albums.length > 1 ? "s" : ""}`,
    ]
      .filter(Boolean)
      .join(" and ");
    const up = pathName(byId(albums()), change.parent);
    if (!confirm(`Delete the folder “${a.name}”?${what ? ` Its ${what} move to ${up}.` : ""}`)) return false;
    for (const x of change.albums) await putAlbum(space, x);
    for (const id of change.images) await updateRender(space, id, (r) => ({ ...r, album: change.parent }));
    await removeAlbum(a.id);
    store.set(filterAtom, (f) => (f.album === a.id ? { ...f, album: change.parent ?? "" } : f));
    notify(`Deleted the folder “${a.name}”`);
    return true;
  };

  const create = (name: string, parent: string | undefined) => createAlbum(space, name, parent);

  return { moveTo, workIn, chooseWorkIn, create, rename, relocate, remove };
}
