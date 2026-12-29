// The recipe being edited: written back to the workspace's draft once typing pauses, and on leaving.
import { useAtomValue, useStore } from "jotai";
import { useEffect } from "react";

import { saveDraft } from "@/data/db/drafts";
import { useLoraNotes } from "@/data/db/lora-notes";
import { useSpace } from "@/data/db/space";
import { useCatalog } from "@/data/queries";
import { resolve } from "@/domain/looks/catalog";
import { triggersOf } from "@/domain/looks/loras";
import { recipeAtom } from "@/state/studio";

/** Mounted once, by the studio. */
export function useDraftAutosave() {
  const store = useStore();
  const space = useSpace();
  useEffect(() => {
    let saved = store.get(recipeAtom);
    let timer: number | undefined;
    const flush = () => {
      clearTimeout(timer);
      const now = store.get(recipeAtom);
      if (now !== saved) void saveDraft(space, now);
      saved = now;
    };
    const unsubscribe = store.sub(recipeAtom, () => {
      clearTimeout(timer);
      timer = window.setTimeout(flush, 300);
    });
    window.addEventListener("pagehide", flush);
    return () => {
      unsubscribe();
      window.removeEventListener("pagehide", flush);
      flush(); // closing the workspace within 300 ms of an edit
    };
  }, [store, space]);
}

/** The model family the recipe runs with, once the model list has loaded. */
function useFamily() {
  const recipe = useAtomValue(recipeAtom);
  return resolve(recipe, useCatalog().catalog).family?.id;
}

/** The trigger words of the active LoRAs, in stack order: the stack's own lead the prompt, a character's go into
 * that person's words. */
export function useTriggers() {
  return triggersOf(useAtomValue(recipeAtom).loras, useLoraNotes(), useFamily());
}
