// Generate in Video mode: what it would send, what it would cost, and sending it. The image half is generate.ts.
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { useState } from "react";

import { Locked } from "@/data/api";
import { loadFace, shrink } from "@/data/db/faces";
import { useLoraNotes } from "@/data/db/lora-notes";
import { loadImage } from "@/data/db/renders";
import { useSpace, type Space } from "@/data/db/space";
import { lockApp, useCatalog, useGpu } from "@/data/queries";
import { errorText, median } from "@/domain/format";
import { runnable, unmarked } from "@/domain/looks/loras";
import { plan, runCount, summary } from "@/domain/recipe/batch";
import { canvas, clipBlocked, clipShape, firstGuess, sampling } from "@/domain/recipe/clip";
import { asWritten } from "@/domain/recipe/compose";
import { endOf, type Recipe } from "@/domain/recipe/recipe";
import { subjects } from "@/domain/recipe/references";
import type { Generate } from "@/state/generate";
import { useJobs } from "@/state/jobs";
import { useTriggers } from "@/state/recipe";
import { useClipStack } from "@/state/stacks";
import { clipImagesAtom, focusAtom, recipeAtom, rendersAtom, startAtom } from "@/state/studio";
import { wide } from "@/ui/media";

/** The size the next clip gets: its start image's shape, or the picked one. */
export function useClipSize() {
  const start = useAtomValue(startAtom);
  const { aspect } = useAtomValue(recipeAtom).video;
  return start.state === "image" ? canvas(start.render) : clipShape(aspect);
}

/** Seconds the next clip takes: the median of the last ones like it on this device, a measured guess before that. */
export function useClipTime() {
  const { video } = useAtomValue(recipeAtom);
  const { seconds } = video;
  const offered = useCatalog().catalog.video;
  const steps = offered ? sampling(video, offered).steps : 8;
  const { width, height } = useClipSize();
  const { referenced } = video; // each reference is worked through in every step
  const times = (useAtomValue(rendersAtom) ?? [])
    .filter(
      (r) =>
        !r.enhance && // these took what enhancing and a part do
        !r.continued &&
        r.video?.seconds === seconds &&
        r.steps === steps &&
        !!r.video.references === referenced &&
        Math.abs((r.width * r.height) / (width * height) - 1) < 0.2,
    )
    .slice(0, 15)
    .map((r) => r.seconds);
  return times.length ? median(times) : firstGuess(seconds, steps, { width, height });
}

const REFERENCE_SIDE = 1600; // H3 scales each to the clip's pixel count, a megapixel: more would only take longer to send

const faceOf = (space: Space, r: Recipe, face: string) =>
  loadFace(space, face).catch(() => {
    const name = r.cast.find((c) => c.face === face)?.name;
    throw new Error(`${name}'s face photo is no longer on this device: change or remove it at the person.`);
  });

/** The images the references are, in the order the prompt counts them. */
const picturesOf = (space: Space, r: Recipe) =>
  Promise.all(
    subjects(r, asWritten).pictures.map(async (p) =>
      "face" in p ? faceOf(space, r, p.face) : shrink(await loadImage(space, p.image), REFERENCE_SIDE),
    ),
  );

export function useGenerateClip(): Omit<Generate, "rerender"> {
  const store = useStore();
  const recipe = useAtomValue(recipeAtom);
  const start = useAtomValue(startAtom);
  const images = useAtomValue(clipImagesAtom);
  const space = useSpace();
  const setFocus = useSetAtom(focusAtom);
  const { catalog, error: catalogError } = useCatalog();
  const { gpu } = useGpu();
  const { loras, family } = useClipStack();
  const notes = useLoraNotes();
  const triggers = useTriggers();
  const { animate } = useJobs();
  const size = useClipSize();
  const each = useClipTime();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const runs = runCount(recipe);
  const seconds = each * runs;
  const blocked = (() => {
    if (catalogError) return "model list unavailable";
    if (!catalog.models.length) return "loading…";
    if (!catalog.video) return "this deploy has no video model";
    return clipBlocked(recipe, catalog.video, images);
  })();

  const submit = async () => {
    const { video } = catalog;
    if (blocked || sending || !family || !video) return;
    const r = store.get(recipeAtom); // as it is now, not as it was when this rendered
    const from = start.state === "image" ? start.render : undefined;
    setError("");
    setSending(true);
    try {
      const batch = crypto.randomUUID();
      const references = r.video.referenced ? await picturesOf(space, r) : [];
      const last = endOf(r.video);
      const end = last ? await loadImage(space, last) : undefined;
      const active = runnable(
        loras.filter((l) => !unmarked(l, notes)),
        notes,
        family.id,
      );
      const names = r.cast.flatMap((c) => (c.savedId ? [c.name] : []));
      const characterName = from ? from.characterName : names.join(" & ") || undefined;
      for (const [i, run] of plan(r, triggers).entries()) {
        const started = await animate(
          {
            prompt: run.prompt,
            script: run.script ?? run.prompt,
            seconds: r.video.seconds,
            ...sampling(r.video, video),
            loras: active,
            seed: run.seed,
            stop_after: r.stopAfter,
            ...(from ? {} : size),
          },
          // in its start image's stack, and so its folder
          { recipe: run.recipe, characterName, batch, from, album: from ? from.album : r.album },
          { references, end },
        );
        if (i === 0) setFocus(started.id);
      }
      if (!wide()) window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      if (e instanceof Locked) lockApp();
      else setError(errorText(e));
    } finally {
      setSending(false);
    }
  };

  return {
    submit,
    sending,
    error: error || (catalogError ? errorText(catalogError) : ""),
    blocked,
    runs,
    seconds,
    cost: gpu ? (seconds * gpu.rate_per_hour) / 3600 : null,
    booting: gpu ? !gpu.booted : false,
    stopAfter: recipe.stopAfter,
    draft: false,
    label: summary(recipe) ?? `${recipe.video.seconds} s · ${size.width}×${size.height}`,
  };
}
