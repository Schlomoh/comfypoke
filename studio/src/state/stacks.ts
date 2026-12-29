// The LoRA stacks: one per kind of model, each with the family it runs in and the people whose characters bring LoRAs
// into it. Everything that shows or changes a stack takes it from here, whichever recipe field it lives in.
import { atom, useAtomValue, useSetAtom, useStore } from "jotai";
import { useCallback, useEffect } from "react";

import { updateSaved, useSavedList } from "@/data/db/saved";
import { useSpace } from "@/data/db/space";
import { useCatalog } from "@/data/queries";
import { resolve } from "@/domain/looks/catalog";
import { handedOver, reassign, syncCastLoras, withLora, type Handoff } from "@/domain/looks/loras";
import { shownIn } from "@/domain/people/people-in";
import type { Person, StackLora } from "@/domain/recipe/recipe";
import { recipeAtom, startAtom } from "@/state/studio";

type StackId = "image" | "video";
export type Stack = {
  id: StackId;
  loras: StackLora[];
  change: (f: (loras: StackLora[]) => StackLora[]) => void;
  family: { id: string; label: string } | undefined; // undefined while the model list loads
  people: Pick<Person, "savedId">[]; // whose characters' LoRAs belong in it
  asks: boolean; // a LoRA that does not say what it was made for waits for an answer (domain/looks/loras.ts unmarked)
};

function useImageStack(): Stack {
  const recipe = useAtomValue(recipeAtom);
  const setRecipe = useSetAtom(recipeAtom);
  const { catalog } = useCatalog();
  const change = useCallback(
    (f: (loras: StackLora[]) => StackLora[]) =>
      setRecipe((r) => {
        const loras = f(r.loras);
        return loras === r.loras ? r : { ...r, loras };
      }),
    [setRecipe],
  );
  return {
    id: "image",
    loras: recipe.loras,
    change,
    family: resolve(recipe, catalog).family,
    people: recipe.cast,
    asks: false,
  };
}

/** Whose characters a clip shows: those in the image it starts from, or without one those written. */
const clipPeopleAtom = atom((get) => {
  const start = get(startAtom);
  if (start.state === "none") return get(recipeAtom).cast;
  return start.state === "image" ? shownIn(start.render).map((savedId) => ({ savedId })) : [];
});

export function useClipStack(): Stack {
  const { loras } = useAtomValue(recipeAtom).video;
  const setRecipe = useSetAtom(recipeAtom);
  const { video } = useCatalog().catalog;
  const { state } = useAtomValue(startAtom);
  const loading = state === "loading" || state === "coming"; // who is in it is not known yet
  const change = useCallback(
    (f: (loras: StackLora[]) => StackLora[]) =>
      setRecipe((r) => {
        const next = f(r.video.loras);
        return next === r.video.loras ? r : { ...r, video: { ...r.video, loras: next } };
      }),
    [setRecipe],
  );
  return {
    id: "video",
    loras,
    change,
    family: video && !loading ? video : undefined,
    people: useAtomValue(clipPeopleAtom),
    asks: true,
  };
}

/** The stack the next Generate runs with. */
export function useStack(): Stack {
  const image = useImageStack();
  const clip = useClipStack();
  return useAtomValue(recipeAtom).mode === "video" ? clip : image;
}

/** A LoRA changing owner, by stack: the stack and the saved characters are two stores, so the stack follows once the
 * characters show the change (useSync), keeping the LoRA's place, strength and switch. */
const handoffsAtom = atom<Partial<Record<StackId, Handoff>>>({});

/** Keeps the characters' LoRAs in a stack as its people come and go, saved characters change and the family changes
 * (domain/looks/loras.ts). Nothing moves while the model list loads. */
function useSync({ id, change, people, family: { id: family } = { id: "", label: "" } }: Stack) {
  const store = useStore();
  const saved = useSavedList();
  const handoff = useAtomValue(handoffsAtom)[id];
  useEffect(() => {
    if (!family || !saved) return; // both still loading: nothing moves
    const known = (who?: string) => !who || saved.some((s) => s.id === who);
    const stale =
      !!handoff &&
      (handoff.family !== family || // the model changed meanwhile: the write went to the other family's list
        !known(handoff.from) ||
        !known(handoff.to) || // deleted meanwhile
        (!!handoff.to && !people.some((c) => c.savedId === handoff.to))); // left the picture: the look keeps it
    if (handoff && !stale && !handedOver(handoff, saved, family)) return; // being written: wait for it
    change((loras) =>
      syncCastLoras(handoff && !stale ? reassign(loras, handoff) : loras, people, saved, family),
    );
    if (handoff) store.set(handoffsAtom, (h) => ({ ...h, [id]: undefined }));
  }, [store, id, change, people, saved, family, handoff]);
}

/** Mounted once, by the studio. */
export function useCastLoras() {
  useSync(useImageStack());
  useSync(useClipStack());
}

/** Gives a LoRA of the stack to a saved character, or back to the look (`to` undefined). */
export function useGiveLora({ id, family }: Stack) {
  const store = useStore();
  const space = useSpace();
  return (lora: StackLora, to: string | undefined) => {
    if (!family || lora.from === to || store.get(handoffsAtom)[id]) return;
    const from = lora.from;
    store.set(handoffsAtom, (h) => ({ ...h, [id]: { name: lora.name, from, to, family: family.id } }));
    const put = (who: string, strength: number | null) =>
      updateSaved(space, who, (s) => ({ ...s, loras: withLora(s.loras, family.id, lora.name, strength) }));
    void (async () => {
      try {
        if (to) await put(to, lora.strength);
        try {
          if (from) await put(from, null);
        } catch (e) {
          if (to) await put(to, null); // both bringing it would list it twice
          throw e;
        }
      } catch {
        store.set(handoffsAtom, (h) => ({ ...h, [id]: undefined }));
      }
    })();
  };
}
