// What the next picture or clip is made from an image shown anywhere: its start, its end, what it refers to, where it is set. Each
// sets the recipe, opens the prompt, and can be undone.
import { useSetAtom, useStore } from "jotai";

import { useCatalog } from "@/data/queries";
import { isPicture, type Render } from "@/domain/library/render";
import { endWaiting, laterShots, startOf } from "@/domain/recipe/recipe";
import { animated, ending, referring, unanimated, unended, unreferred } from "@/domain/recipe/restore";
import { comingAtom, focusAtom, recipeAtom, rendersAtom, tabAtom, viewerAtom } from "@/state/studio";
import { notify } from "@/ui/notify";

export function useNext() {
  const store = useStore();
  const setRecipe = useSetAtom(recipeAtom);
  const setTab = useSetAtom(tabAtom);
  const { catalog } = useCatalog();

  /** Makes a render the image the next clip starts from, in Video mode, at the rows that say what moves. */
  const animate = (r: Render) => {
    if (!catalog.video) return;
    if (!isPicture(r)) return notify("A clip starts from an image, not from another clip.");
    const [before, tab] = [store.get(recipeAtom), store.get(tabAtom)];
    if (
      before.mode === "video" &&
      startOf(before.video) === r.id &&
      tab === "prompt" &&
      !store.get(viewerAtom)
    )
      return;
    setRecipe((x) => animated(x, r.id));
    store.set(focusAtom, r.id);
    store.set(viewerAtom, null);
    setTab("prompt");
    const both = endWaiting(before.video) ? " and ends on the one you picked" : "";
    notify(`The next clip starts from this image${both}: say what moves`, {
      action: {
        label: "Undo",
        run: () => {
          setRecipe((x) => unanimated(x, before));
          setTab(tab);
        },
      },
    });
  };

  /** Makes a render the image the next clip ends on, before or after the one it starts from is picked. */
  const endOn = (r: Render) => {
    const [before, tab] = [store.get(recipeAtom), store.get(tabAtom)];
    // a start that was deleted is none: this end then waits for another
    const { start } = before.video;
    const renders = store.get(rendersAtom);
    const gone = !!renders && !renders.some((x) => x.id === start) && !store.get(comingAtom).has(start ?? "");
    setRecipe((x) => ending(gone ? { ...x, video: { ...x.video, start: null } } : x, r.id));
    store.set(viewerAtom, null);
    setTab("prompt");
    const starts = startOf(store.get(recipeAtom).video);
    const cuts = laterShots(before.video).length ? " Its cuts are out: it takes one path there." : "";
    const said = starts ? "say how it gets there." : "now pick what it starts from.";
    notify(`The next clip ends on this image: ${said}${cuts}`, {
      action: {
        label: "Undo",
        run: () => {
          setRecipe((x) => unended(x, before));
          setTab(tab);
        },
      },
    });
  };

  /** Makes a render a reference of the next clip, in Video mode, where what it is for is said. */
  const refer = (r: Render) => {
    const [before, tab] = [store.get(recipeAtom), store.get(tabAtom)];
    const id = crypto.randomUUID();
    setRecipe((x) => referring(x, r.id, id));
    store.set(viewerAtom, null);
    setTab("prompt");
    notify("The next clip takes from this image: say what", {
      action: {
        label: "Undo",
        run: () => {
          setRecipe((x) => unreferred(x, before, id));
          setTab(tab);
        },
      },
    });
  };

  /** Sets the next picture in this one, in Image mode, at the rows that say who comes in. */
  const setIn = (r: Render) => {
    const [{ mode, place }, tab] = [store.get(recipeAtom), store.get(tabAtom)];
    setRecipe((x) => ({ ...x, mode: "image", place: r.id }));
    store.set(viewerAtom, null);
    setTab("prompt");
    notify("The next picture is set in this one: say who comes in", {
      action: {
        label: "Undo",
        run: () => {
          setRecipe((x) => ({ ...x, mode, place }));
          setTab(tab);
        },
      },
    });
  };

  return { animate, endOn, refer, setIn };
}
