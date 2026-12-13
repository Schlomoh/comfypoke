// What the library shows: the images in one album (or every image, folders ignored), marked best, of one character.
// An album holds whole stacks (albums.ts), so filtering by it never splits one.
import { byId, placed, type Album } from "@/domain/library/albums";
import type { Render } from "@/domain/library/render";

/** album: the one browsed, "" the top level; everywhere: every image at once, albums ignored. */
export type LibraryFilter = { best: boolean; character: string; album: string; everywhere: boolean };
export const NO_FILTER: LibraryFilter = { best: false, character: "", album: "", everywhere: false };

export const characterNames = (rs: readonly Render[]) => [
  ...new Set(rs.flatMap((r) => (r.characterName ? [r.characterName] : []))),
];

/** The filter as it applies to these images: a character none of them has any more, or an album since deleted, is dropped. */
export function inEffect(f: LibraryFilter, rs: readonly Render[], albums: readonly Album[]): LibraryFilter {
  return {
    ...f,
    character: characterNames(rs).includes(f.character) ? f.character : "",
    album: placed(byId(albums), f.album) ?? "",
  };
}

/** The images the filter lets through, in their order. */
export function applyFilter(rs: readonly Render[], f: LibraryFilter, albums: readonly Album[]): Render[] {
  const ids = byId(albums);
  return rs.filter(
    (r) =>
      (f.everywhere || (placed(ids, r.album) ?? "") === f.album) &&
      (!f.character || r.characterName === f.character) &&
      (!f.best || r.best),
  );
}
