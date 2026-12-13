// Folders of the library, called albums here because "folder" is already the directory Save writes to
// (data/folder.ts). An image is in one album or at the top level, like a file, and albums nest. A stack (an image and
// everything made from it, lineage.ts) moves as one, and an edit or upscale lands in its source's album.
import { family } from "@/domain/library/lineage";
import type { Render } from "@/domain/library/render";

export type Album = { id: string; name: string; parent?: string; createdAt: number };
export type Albums = ReadonlyMap<string, Album>;

export const byId = (list: readonly Album[]): Albums => new Map(list.map((a) => [a.id, a]));

/** The album an id names, or undefined for the top level: an album deleted meanwhile counts as none. */
export const placed = (albums: Albums, id: string | undefined) => (id && albums.has(id) ? id : undefined);

/** The albums from the top level down to this one. */
export function pathOf(albums: Albums, id: string | undefined): Album[] {
  const path: Album[] = [];
  for (
    let a = id ? albums.get(id) : undefined;
    a && !path.includes(a);
    a = a.parent ? albums.get(a.parent) : undefined
  )
    path.unshift(a);
  return path;
}

export const pathName = (albums: Albums, id: string | undefined) =>
  pathOf(albums, id)
    .map((a) => a.name)
    .join(" / ") || "Library";

/** The albums directly in `parent` (undefined: the top level), by name. */
const childrenOf = (list: readonly Album[], parent: string | undefined) => {
  const albums = byId(list);
  return list
    .filter((a) => placed(albums, a.parent) === parent)
    .toSorted((a, b) => a.name.localeCompare(b.name));
};

/** The albums inside `parent` (undefined: the top level) in the order stepping goes through their images: each one's own
 * albums before it, as an album's tiles come before its images, and albums side by side by name. */
export const inStepOrder = (list: readonly Album[], parent: string | undefined): string[] =>
  childrenOf(list, parent).flatMap((a) => [...inStepOrder(list, a.id), a.id]);

/** The album and every album inside it, at any depth. */
export function within(list: readonly Album[], id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const a of list)
      if (a.parent && out.has(a.parent) && !out.has(a.id)) {
        out.add(a.id);
        grew = true;
      }
  }
  return out;
}

/** Every album as a tree, depth first, each with how deep it sits; `skip` and what is inside them are left out. */
export function tree(list: readonly Album[], skip?: ReadonlySet<string>) {
  const out: { album: Album; depth: number }[] = [];
  const walk = (parent: string | undefined, depth: number) => {
    for (const a of childrenOf(list, parent))
      if (!skip?.has(a.id)) {
        out.push({ album: a, depth });
        walk(a.id, depth + 1);
      }
  };
  walk(undefined, 0);
  return out;
}

/** Each album directly in `parent`, with how many images are in it at any depth and the newest of them, for its tile. */
export function tiles(list: readonly Album[], rs: readonly Render[], parent: string | undefined) {
  const albums = byId(list);
  return childrenOf(list, parent).map((album) => {
    const inside = within(list, album.id);
    const mine = rs.filter((r) => {
      const at = placed(albums, r.album);
      return at !== undefined && inside.has(at);
    });
    return { album, count: mine.length, cover: mine.at(0) }; // renders are newest first
  });
}

/** What moving these images moves: each with its whole stack, so a stack never sits in two albums. */
export function moving(all: Render[], ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const id of ids) for (const x of family(all, id)) out.add(x);
  return out;
}

/** What deleting an album changes: the albums and images directly in it move up to its parent. */
export function emptied(list: readonly Album[], rs: readonly Render[], id: string) {
  const albums = byId(list);
  const parent = placed(albums, albums.get(id)?.parent);
  return {
    parent,
    albums: list.filter((a) => placed(albums, a.parent) === id).map((a) => ({ ...a, parent })),
    images: rs.filter((r) => placed(albums, r.album) === id).map((r) => r.id),
  };
}
