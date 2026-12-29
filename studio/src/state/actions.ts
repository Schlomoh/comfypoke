// What can be done to an image from anywhere it is shown (stage, viewer, library, keyboard), and moving
// between images. Each reads the store when it runs, so a held arrow key never acts on a stale image.
import { useSetAtom, useStore } from "jotai";
import { useEffect } from "react";

import { Locked } from "@/data/api";
import { removeRender, useRenders } from "@/data/db/renders";
import { lockApp, useCatalog } from "@/data/queries";
import { errorText } from "@/domain/format";
import { placeIn } from "@/domain/library/lineage";
import {
  enhancedSaid,
  isPicture,
  pictureBehind,
  withUpscales,
  type Enhance,
  type Render,
} from "@/domain/library/render";
import { parseRecipe } from "@/domain/parse";
import {
  EMPTY,
  endWaiting,
  fromSize,
  laterShots,
  legacyUnet,
  phrase,
  startOf,
  type Recipe,
} from "@/domain/recipe/recipe";
import {
  animated,
  ending,
  clipReused,
  imageReused,
  referring,
  unanimated,
  unended,
  unreferred,
} from "@/domain/recipe/restore";
import { upscaleOf } from "@/state/generate";
import { useJobs } from "@/state/jobs";
import {
  comingAtom,
  missedAtom,
  cursorAtom,
  focusAtom,
  jobsAtom,
  orderOfAtom,
  recipeAtom,
  rendersAtom,
  sequenceAtom,
  tabAtom,
  viewerAtom,
} from "@/state/studio";
import { notify } from "@/ui/notify";

/** Decrypts the workspace's renders into rendersAtom. Mounted once, by the studio. */
export function useRendersSync() {
  const store = useStore();
  const renders = useRenders();
  useEffect(() => {
    store.set(rendersAtom, renders);
    if (!renders) return;
    // a finished job has done its part once its render is listed
    const ids = new Set(renders.map((r) => r.id));
    const jobs = store.get(jobsAtom);
    if (jobs.some((j) => j.saved && ids.has(j.id)))
      store.set(
        jobsAtom,
        jobs.filter((j) => !(j.saved && ids.has(j.id))),
      );
  }, [store, renders]);
}

/** The library's thumbnail for an item, wherever it is on screen (the phone tab and the desktop column both have one). */
const revealThumb = (id: string) => {
  const at = CSS.escape(id); // an image inside a closed stack shows as its stack's tile
  for (const el of document.querySelectorAll(`[data-render="${at}"], [data-stack~="${at}"]`))
    el.scrollIntoView({ block: "nearest" });
};

export function useImageActions() {
  const store = useStore();
  const setRecipe = useSetAtom(recipeAtom);
  const setTab = useSetAtom(tabAtom);
  const { catalog } = useCatalog();
  const { upscale, enhance: startEnhance } = useJobs();

  /** Loads a render's settings back into the editor. A render from before recipes were kept comes back as its prompt, verbatim, in the scene's Extra row. */
  const reuse = (r: Render) => {
    if (!r.recipe && !r.prompt.trim()) {
      notify("Nothing to reuse: this image has no prompt behind it.");
      return;
    }
    store.set(missedAtom, []); // of another recipe
    if (r.video) {
      setRecipe((now) => clipReused(now, r));
      store.set(viewerAtom, null);
      return setTab("prompt");
    }
    const base: Recipe = r.recipe
      ? parseRecipe(r.recipe)
      : { ...EMPTY, scene: { ...EMPTY.scene, extra: [phrase(r.prompt)] }, ...fromSize(r.width, r.height) };
    // the model as actually rendered; older renders and recipes only knew "turbo" or "raw"
    const unet = r.unet ?? legacyUnet(r.model);
    const suggested = catalog.models.find((m) => m.file === unet)?.family;
    // the family is pinned only when it differs from what the model list suggests; with no list yet, it stays as rendered
    const family = r.family && (catalog.models.length === 0 || r.family !== suggested) ? r.family : null;
    // the album being worked in and what the next clip is set to stay: the image's own album is where it went then
    setRecipe((now) => imageReused(now, { ...base, unet, family, seed: r.seed, count: 1 }));
    store.set(viewerAtom, null);
    setTab("prompt");
  };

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

  /** Puts a render on the stage with the Edit tab open beside it; for a clip, the image it was made from. */
  const edit = (clicked: Render) => {
    const r = isPicture(clicked) ? clicked : pictureBehind(clicked, store.get(rendersAtom) ?? []);
    if (!r) return notify("A clip cannot be edited, and there is no image behind this one.");
    store.set(focusAtom, r.id);
    store.set(viewerAtom, null);
    setTab("edit");
  };

  /** Upscales with the Model tab's settings, one job each; the results land in the library as new images. */
  const upscaleMany = async (chosen: Render[]) => {
    const rs = chosen.filter(isPicture);
    const clips = chosen.length - rs.length;
    if (!rs.length) return notify("A clip is enhanced on its own, from its Enhance button.");
    const recipe = store.get(recipeAtom);
    const u = upscaleOf(recipe);
    notify(
      `Upscaling ${rs.length > 1 ? `${rs.length} images` : "the image"} to ${u.megapixels} MP${u.prompt.trim() ? " with a touch-up" : ""}${clips ? `; ${clips} clip${clips > 1 ? "s" : ""} left out` : ""}`,
    );
    for (const r of rs) {
      try {
        await upscale(r, u, recipe.stopAfter);
      } catch (e) {
        if (e instanceof Locked) {
          lockApp();
          return;
        }
        return notify(`Could not start the upscale: ${errorText(e)}`, { bad: true });
      }
    }
  };

  /** Makes a clip sharper, smoother or both, as a clip of its own. */
  const enhance = async (r: Render, e: Enhance) => {
    notify(`Enhancing the clip: ${enhancedSaid(e)}`);
    try {
      await startEnhance(r, e, store.get(recipeAtom).stopAfter);
    } catch (err) {
      if (err instanceof Locked) lockApp();
      else notify(`Could not enhance it: ${errorText(err)}`, { bad: true });
    }
  };

  /** Deletes renders and every upscale made from them, after asking once. The ids deleted, or null when not confirmed. */
  const removeMany = async (rs: Render[]) => {
    const ids = withUpscales(
      rs.map((r) => r.id),
      store.get(rendersAtom) ?? [],
    );
    const extra = ids.size - rs.length;
    const word = rs.every((r) => r.video) ? "clip" : "image";
    const what = rs.length === 1 ? `this ${word}` : `${rs.length} ${word}s`;
    const also = extra
      ? ` and ${extra} ${extra > 1 ? "others" : "other"} made from ${rs.length === 1 ? "it" : "them"}`
      : "";
    if (!confirm(`Delete ${what}${also} from this device?`)) return null;
    for (const id of ids) await removeRender(id);
    notify(`Deleted ${ids.size} ${word}${ids.size > 1 ? "s" : ""}`);
    return ids;
  };

  /** Where an image or job sits in the sequence; a fraction for an image left out of its stack's trail. */
  const place = (id: string) => placeIn(store.get(sequenceAtom), store.get(orderOfAtom).get(id), id);

  /** Deletes one image (and its upscales), then shows the next one where it was. */
  const remove = async (r: Render) => {
    const items = store.get(sequenceAtom); // as browsing goes
    const at = place(r.id) ?? -1;
    const gone = await removeMany([r]);
    if (!gone) return;
    const left = (start: number, dir: 1 | -1) => {
      for (let i = start; i >= 0 && i < items.length; i += dir) if (!gone.has(items[i])) return items[i];
    };
    // the next image in the sequence, else the one before
    const after = left(Math.floor(at) + 1, 1) ?? left(Math.ceil(at) - 1, -1);
    store.set(focusAtom, after ?? null);
    if (store.get(viewerAtom)) store.set(viewerAtom, after ?? null);
  };

  /** Moves through the queue and the library by n images. From an image left out of its trail, the first step goes to
   * the trail image next to it in its stack. The zoom stays as it is. */
  const step = (n: number) => {
    const items = store.get(sequenceAtom);
    const from = store.get(cursorAtom);
    const at = (from ? place(from) : undefined) ?? -1;
    const to = Math.min(items.length - 1, Math.max(0, (n > 0 ? Math.floor(at) : Math.ceil(at)) + n));
    const next = items[to];
    if (!next || (at >= 0 && (n > 0 ? to <= at : to >= at))) return false; // at an end: stay
    if (store.get(viewerAtom)) store.set(viewerAtom, next);
    store.set(focusAtom, next);
    revealThumb(next);
    return true;
  };

  /** Shows an image or job on the stage and in the viewer. */
  const open = (id: string) => {
    store.set(focusAtom, id);
    store.set(viewerAtom, id);
  };

  return { reuse, edit, animate, endOn, refer, upscaleMany, enhance, removeMany, remove, step, open };
}
