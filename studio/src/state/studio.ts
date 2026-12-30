// The open workspace's state as atoms. Each workspace gets a store of its own (WorkspaceProvider), so
// nothing of one can show in another, and closing it drops everything. What is stored on the device
// stays in IndexedDB (@/data/db); the atoms hold what is on screen and what it is derived from.
import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";

import { inStepOrder, type Album } from "@/domain/library/albums";
import type { Job } from "@/domain/library/job";
import {
  applyFilter,
  characterNames,
  inEffect,
  NO_FILTER,
  type LibraryFilter,
} from "@/domain/library/library-filter";
import { depthFirst, stacks, trail, visible } from "@/domain/library/lineage";
import type { Render } from "@/domain/library/render";
import { EMPTY, startOf, type Recipe, endOf } from "@/domain/recipe/recipe";
import { FIT, type View } from "@/domain/view";

export type Tab = "prompt" | "look" | "edit" | "library";
/** The layers over the studio; at most one at a time. */
export type Layer = "activity" | "renders" | "workspace" | "keys" | null;

export const recipeAtom = atom<Recipe>(EMPTY);
export const tabAtom = atom<Tab>("prompt");
/** On a phone, while the prompt or the look is written or the library browsed, the stage is a strip: the image small, a
 * tap opens it, and its buttons are the viewer's. In the library a thumbnail opens the viewer itself, so the grid gets
 * the screen. A render on its way keeps its bar, to see it and cancel it. */
export const stripTab = (tab: Tab) => tab === "prompt" || tab === "look" || tab === "library";
export const layerAtom = atom<Layer>(null);
/** The image or job on the stage; null shows the newest. */
export const focusAtom = atom<string | null>(null);
/** The image or job in the full-screen viewer; null when it is closed. */
export const viewerAtom = atom<string | null>(null);
/** The image being framed anew (features/frame/reframe.tsx); `pair`: a clip's start and end on it, to begin with. */
export const reframeAtom = atom<{ id: string; pair?: boolean } | null>(null);
/** The clip being gone on with (features/library/continue-sheet.tsx), by its id. */
export const continueAtom = atom<string | null>(null);
export const infoAtom = atom(false); // the viewer's info panel
/** One zoom for the stage and the viewer, kept across images, so two seeds compare at the same spot. */
export const viewAtom = atom<View>(FIT);
/** The library's filter as picked: the album browsed, best, a character (domain/library/library-filter.ts). */
export const filterAtom = atom<LibraryFilter>(NO_FILTER);
/** The renders being picked among (features/pick); null when not picking. */
export const pickAtom = atom<string[] | null>(null);
/** Every image blanked to a plain tile, for working where others can see the screen. Kept across reloads. */
export const veilAtom = atomWithStorage("studio.veil", false, undefined, { getOnInit: true });

/** The workspace's renders, newest first; undefined while they are decrypted. Filled by useRendersSync. */
export const rendersAtom = atom<Render[] | undefined>(undefined);
export const jobsAtom = atom<Job[]>([]);
/** The workspace's albums, the library's folders; undefined while they are decrypted. Filled by useAlbumsSync. */
export const albumsAtom = atom<Album[] | undefined>(undefined);

const allRendersAtom = atom((get) => get(rendersAtom) ?? []);
export const allAlbumsAtom = atom((get) => get(albumsAtom) ?? []);

/** Jobs not yet in the library. A finished job stays until its render is listed, so the viewer goes from one to the other in place. */
export const liveJobsAtom = atom((get) => {
  const ids = new Set(get(allRendersAtom).map((r) => r.id));
  return get(jobsAtom).filter((j) => !(j.saved && ids.has(j.id)));
});

export const characterNamesAtom = atom((get) => characterNames(get(allRendersAtom)));
/** The filter as applied: the last image of a character may be gone, or the album browsed deleted (in another tab). */
export const libraryFilterAtom = atom((get) =>
  inEffect(get(filterAtom), get(allRendersAtom), get(allAlbumsAtom)),
);

/** What the library shows, in its order. */
export const shownAtom = atom((get) =>
  applyFilter(get(allRendersAtom), get(libraryFilterAtom), get(allAlbumsAtom)),
);
/** What the library shows as stacks (domain/library/lineage.ts): one tile per image and everything made from it. */
export const stacksAtom = atom((get) => stacks(get(shownAtom)));
/** Batches showing the stacks picked over in them, which otherwise fold away. */
export const unfoldedAtom = atom<ReadonlySet<string>>(new Set<string>());
/** The stacks on screen: picked-over ones in a folded batch are not. Browsing and "select all" go by these. */
export const visibleStacksAtom = atom((get) => visible(get(stacksAtom), get(unfoldedAtom)));
/** Whether stepping through the images goes into the albums inside the one browsed, before its own images, as their
 * tiles come first; off, it keeps to the album's own images. */
export const stepIntoAlbumsAtom = atom(true);
/** The stacks stepping goes through, album by album: those inside the one browsed (each with its own albums first),
 * then its own. Browsing everything is one flat list already. */
const steppedAtom = atom((get) => {
  const f = get(libraryFilterAtom);
  const albums = get(allAlbumsAtom);
  const inside = f.everywhere || !get(stepIntoAlbumsAtom) ? [] : inStepOrder(albums, f.album || undefined);
  return [
    ...inside.map((album) => stacks(applyFilter(get(allRendersAtom), { ...f, album }, albums))),
    get(stacksAtom),
  ];
});
/** Each stepped image's stack, depth first, by id: where stepping goes on from an image left out of its trail. */
export const orderOfAtom = atom(
  (get) =>
    new Map(
      get(steppedAtom)
        .flat()
        .flatMap((s) => {
          const ids = depthFirst(s).map((m) => m.id);
          return ids.map((id) => [id, ids]);
        }),
    ),
);
/** How many images the ★ would leave, with the rest of the filter as it is. */
export const bestCountAtom = atom(
  (get) =>
    applyFilter(get(allRendersAtom), { ...get(libraryFilterAtom), best: false }, get(allAlbumsAtom)).filter(
      (r) => r.best,
    ).length,
);

/** The words of the idea sorted last that found no place in the rows (features/prompt/scene-box.tsx). */
export const missedAtom = atom<readonly string[]>([]);

/** The images on their way: a job's id is that of the render it becomes. */
export const comingAtom = atom((get) => new Set(get(jobsAtom).flatMap((j) => (j.error ? [] : [j.id]))));
/** What a clip would start from: nothing (words alone), an image, one still being made (features/frame/reframe.tsx), one since deleted, or not known while the workspace's
 * renders are decrypted. */
export type Start = { state: "none" | "loading" | "coming" | "gone" } | { state: "image"; render: Render };
export const startAtom = atom((get): Start => {
  const start = startOf(get(recipeAtom).video);
  if (!start) return { state: "none" };
  const all = get(rendersAtom);
  if (!all) return { state: "loading" };
  const render = all.find((r) => r.id === start);
  if (render) return { state: "image", render };
  return { state: get(comingAtom).has(start) ? "coming" : "gone" };
});

/** How the picture the next render is set in is doing; "none" when there is nothing to wait for. */
export const placeAtom = atom((get) => {
  const { place } = get(recipeAtom);
  if (!place || !get(rendersAtom) || get(rendersAtom)?.some((r) => r.id === place)) return "none";
  return get(comingAtom).has(place) ? "coming" : "gone";
});

/** How the images behind the next clip are doing: its start image, or those its references take from. */
export const clipImagesAtom = atom((get) => {
  const { referenced, refs } = get(recipeAtom).video;
  if (!referenced) {
    const [{ state }, end] = [get(startAtom), endOf(get(recipeAtom).video)];
    if (state !== "image" || !end || get(rendersAtom)?.some((r) => r.id === end)) return state;
    return get(comingAtom).has(end) ? "coming" : "gone";
  }
  const all = get(rendersAtom);
  if (!all) return "loading";
  return refs.every((x) => all.some((r) => r.id === x.image)) ? "none" : "gone";
});

/** What the stage shows: the focused job, else the focused render, else the newest of either. */
export const stageAtom = atom((get) => {
  const focus = get(focusAtom);
  const live = get(liveJobsAtom);
  const all = get(allRendersAtom);
  const job = focus ? live.find((j) => j.id === focus) : live[0];
  if (job) return { job, render: undefined };
  return { job: undefined, render: all.find((r) => r.id === focus) ?? all[0] };
});

/** The batch the stage shows side by side, to mark the best (features/stage/compare.tsx): only while it is the shown
 * render's, so another image, or a new Generate, shows alone again. */
export const compareAtom = atom<string | null>(null);

/** The renders of the stage's batch, oldest first, when there are two or more to compare. */
export const batchAtom = atom((get) => {
  const batch = get(stageAtom).render?.batch;
  const xs = batch ? get(allRendersAtom).filter((r) => r.batch === batch) : [];
  return xs.length > 1 ? xs.toReversed() : [];
});

/** What the viewer shows: always the stored version of a render (Best changes it), or a job in flight. */
export const viewerItemAtom = atom((get) => {
  const id = get(viewerAtom);
  if (!id) return { render: null, job: null };
  const render = get(allRendersAtom).find((r) => r.id === id) ?? null;
  const job = render ? null : (get(liveJobsAtom).find((j) => j.id === id) ?? null);
  return { render, job };
});

/** Where keyboard browsing starts: the viewer's item, else the stage's. */
export const cursorAtom = atom((get) => {
  const { render, job } = get(viewerItemAtom);
  const stage = get(stageAtom);
  return (render ?? job ?? stage.job ?? stage.render)?.id ?? null;
});

/** Queue and library in the order the library lists them, for stepping through with arrows and swipes: the jobs in
 * flight, then each stack's trail (domain/library/lineage.ts: all of it depth first, or only its bests). */
export const sequenceAtom = atom((get) => [
  ...get(liveJobsAtom).map((j) => j.id),
  ...get(steppedAtom).flatMap((level) =>
    visible(level, get(unfoldedAtom)).flatMap((s) => trail(s).map((m) => m.id)),
  ),
]);
