// Where in the library's folders the grid is: the path back up, a new folder here, and Everything (every image at
// once, folders ignored). Inside a folder: send new renders into it, rename, move or delete it.
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useState } from "react";

import { byId, inStepOrder, pathOf, placed } from "@/domain/library/albums";
import { NameSheet } from "@/features/albums/name-sheet";
import { useAlbumActions } from "@/state/albums";
import { allAlbumsAtom, filterAtom, libraryFilterAtom, recipeAtom, stepIntoAlbumsAtom } from "@/state/studio";
import { Button } from "@/ui/button";

export function AlbumBar() {
  const setFilter = useSetAtom(filterAtom);
  const f = useAtomValue(libraryFilterAtom);
  const list = useAtomValue(allAlbumsAtom);
  const albums = byId(list);
  const current = placed(albums, useAtomValue(recipeAtom).album);
  const act = useAlbumActions();
  const [naming, setNaming] = useState<"new" | "rename" | null>(null);
  const path = pathOf(albums, f.album);
  const here = f.everywhere ? undefined : path.at(-1);
  const go = (album: string | undefined) => setFilter((x) => ({ ...x, album: album ?? "" }));
  const working = !!here && here.id === current;
  const [stepInto, setStepInto] = useAtom(stepIntoAlbumsAtom);
  const nested = !f.everywhere && inStepOrder(list, f.album || undefined).length > 0;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-w-0 items-center gap-1">
        <nav
          aria-label="Folder"
          className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-[13px]"
        >
          {f.everywhere ? (
            <span className="truncate text-ink">Every image</span>
          ) : (
            <>
              <Button
                variant="text"
                size="inline"
                className="shrink-0 px-0 text-[13px]"
                aria-current={path.length === 0 ? "page" : undefined}
                onClick={() => go(undefined)}
              >
                Library
              </Button>
              {path.map((a, i) => (
                <span key={a.id} className="flex min-w-0 items-center gap-1">
                  <span aria-hidden className="text-faint">
                    /
                  </span>
                  {i === path.length - 1 ? (
                    <span className="truncate text-ink">{a.name}</span>
                  ) : (
                    <Button
                      variant="text"
                      size="inline"
                      className="max-w-24 min-w-0 shrink px-0 text-[13px]"
                      onClick={() => go(a.id)}
                    >
                      <span className="truncate">{a.name}</span>
                    </Button>
                  )}
                </span>
              ))}
            </>
          )}
        </nav>
        {nested && (
          <Button
            variant="text"
            aria-pressed={stepInto}
            onClick={() => setStepInto(!stepInto)}
            title={
              stepInto
                ? "Arrows and swipes go through the folders in here too, before its own images: off keeps to this folder"
                : "Arrows and swipes keep to this folder: on goes through the folders in here too, before its own images"
            }
          >
            into folders
          </Button>
        )}
        {!f.everywhere && (
          <Button variant="text" onClick={() => setNaming("new")} title="A new folder in this one">
            + Folder
          </Button>
        )}
        <Button
          variant="text"
          aria-pressed={f.everywhere}
          onClick={() => setFilter((x) => ({ ...x, everywhere: !x.everywhere }))}
          title="Every image at once, whatever folder it is in"
        >
          Everything
        </Button>
      </div>
      {here && (
        <div className="grid grid-cols-4 gap-2">
          <Button
            variant={working ? "primary" : "ghost"}
            aria-pressed={working}
            onClick={() => act.workIn(working ? undefined : here.id)}
            title={
              working
                ? "New renders go here. Tap to send them to the top level again"
                : "Send new renders here"
            }
          >
            {working ? "→ Here" : "Work here"}
          </Button>
          <Button onClick={() => setNaming("rename")}>Rename</Button>
          <Button onClick={() => act.relocate(here)}>Move</Button>
          <Button variant="danger" onClick={() => void act.remove(here)}>
            Delete
          </Button>
        </div>
      )}
      <NameSheet
        open={naming === "new"}
        title={`New folder in ${here?.name ?? "Library"}`}
        action="Create"
        onClose={() => setNaming(null)}
        onSave={(name) => void act.create(name, here?.id)}
      />
      <NameSheet
        open={naming === "rename" && !!here}
        title="Rename the folder"
        initial={here?.name}
        action="Rename"
        onClose={() => setNaming(null)}
        onSave={(name) => here && act.rename(here, name)}
      />
    </div>
  );
}
