// The download tokens of the model sites, sealed with the workspace and in no backup. One goes to the studio with the
// lookup or download that needs it, which uses it once and keeps nothing (comfy_modal/studio/api/downloads.py).
import { useLiveQuery } from "dexie-react-hooks";

import { sealJson, unsealJson } from "@/data/crypto";
import { db } from "@/data/db/schema";
import { useSpace, type Space } from "@/data/db/space";
import type { Site } from "@/domain/looks/download";

const idOf = (space: Space, site: Site) => `${space.id}:${site}`;

export async function loadToken(space: Space, site: Site) {
  const row = await db.tokens.get(idOf(space, site));
  return row && unsealJson<string>(space.key, row.sealed);
}

/** Keeps a token, or with "" forgets it. */
export async function saveToken(space: Space, site: Site, token: string) {
  const id = idOf(space, site);
  if (!token) {
    await db.tokens.delete(id);
    return;
  }
  const sealed = await sealJson(space.key, token);
  await db.transaction("rw", [db.workspaces, db.tokens], async () => {
    if (await db.workspaces.get(space.id)) await db.tokens.put({ id, ws: space.id, sealed });
  });
}

/** The sites a token is kept for; undefined while that is read. */
export function useTokenSites() {
  const space = useSpace();
  return useLiveQuery(
    async () =>
      (await db.tokens.where("ws").equals(space.id).primaryKeys()).map((id) => id.split(":").at(-1)),
    [space.id],
  );
}
