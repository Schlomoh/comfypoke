// Generate in Video mode: what it would send, what it would cost, and sending it. The image half is generate.ts.
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { useState } from "react";

import { Locked } from "@/data/api";
import { useLoraNotes } from "@/data/db/lora-notes";
import { lockApp, useCatalog, useGpu } from "@/data/queries";
import { errorText, median } from "@/domain/format";
import { runnable, unmarked } from "@/domain/looks/loras";
import { plan, runCount, summary } from "@/domain/recipe/batch";
import { canvas, clipShape, firstGuess, MAX_CLIPS } from "@/domain/recipe/clip";
import { compose } from "@/domain/recipe/compose";
import type { Generate } from "@/state/generate";
import { useJobs } from "@/state/jobs";
import { useTriggers } from "@/state/recipe";
import { useClipStack } from "@/state/stacks";
import { focusAtom, recipeAtom, rendersAtom, startAtom } from "@/state/studio";
import { wide } from "@/ui/media";

/** The size the next clip gets: its start image's shape, or the picked one. */
export function useClipSize() {
  const start = useAtomValue(startAtom);
  const { aspect } = useAtomValue(recipeAtom).video;
  return start.state === "image" ? canvas(start.render) : clipShape(aspect);
}

/** Seconds the next clip takes: the median of the last ones like it on this device, a measured guess before that. */
export function useClipTime() {
  const { seconds, quality } = useAtomValue(recipeAtom).video;
  const { width, height } = useClipSize();
  const times = (useAtomValue(rendersAtom) ?? [])
    .filter(
      (r) =>
        r.video?.seconds === seconds &&
        r.video.quality === quality &&
        Math.abs((r.width * r.height) / (width * height) - 1) < 0.2,
    )
    .slice(0, 15)
    .map((r) => r.seconds);
  return times.length ? median(times) : firstGuess(seconds, quality, { width, height });
}

export function useGenerateClip(): Omit<Generate, "rerender"> {
  const store = useStore();
  const recipe = useAtomValue(recipeAtom);
  const start = useAtomValue(startAtom);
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
  const moves = recipe.video.motion.some((p) => p.on && p.t.trim());
  const blocked = (() => {
    if (catalogError) return "model list unavailable";
    if (!catalog.models.length || start.state === "loading") return "loading…";
    if (!catalog.video) return "this deploy has no video model";
    if (start.state === "gone") return "its start image was deleted: pick another";
    if (start.state === "image" && !moves) return "say what moves";
    if (!compose(recipe, triggers)) return "add a phrase to generate";
    if (runs > MAX_CLIPS) return `${runs} clips: at most ${MAX_CLIPS} at once, take out versions or seeds`;
    return null;
  })();

  const submit = async () => {
    if (blocked || sending || !family) return;
    const r = store.get(recipeAtom); // as it is now, not as it was when this rendered
    const from = start.state === "image" ? start.render : undefined;
    setError("");
    setSending(true);
    try {
      const batch = crypto.randomUUID();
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
            sound: run.sound,
            seconds: r.video.seconds,
            quality: r.video.quality,
            loras: active,
            seed: run.seed,
            stop_after: r.stopAfter,
            ...(from ? {} : size),
          },
          // in its start image's stack, and so its folder
          { recipe: run.recipe, characterName, batch, from, album: from ? from.album : r.album },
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
