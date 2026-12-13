// A workspace's albums, the library's folders, sealed like its renders.
import { useLiveQuery } from "dexie-react-hooks";

import { sealJson } from "@/data/crypto";
import { db } from "@/data/db/schema";
import { useSpace, useUnsealed, type Space } from "@/data/db/space";
import type { Album } from "@/domain/library/albums";

/** This workspace's albums; undefined while they are read. */
export function useAlbums() {
  const space = useSpace();
  const rows = useLiveQuery(() => db.albums.where("ws").equals(space.id).toArray(), [space.id]);
  return useUnsealed(rows) as Album[] | undefined;
}

export const putAlbum = async (space: Space, a: Album) =>
  db.albums.put({ id: a.id, ws: space.id, sealed: await sealJson(space.key, a) });
export const removeAlbum = (id: string) => db.albums.delete(id);
