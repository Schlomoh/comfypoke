// Generate: what it would send, what it would cost, and sending it.
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { useState } from "react";

import { FACE_FAMILIES, Locked } from "@/data/api";
import { loadFace } from "@/data/db/faces";
import { useLoraNotes } from "@/data/db/lora-notes";
import { loadImage } from "@/data/db/renders";
import { useSetups } from "@/data/db/setups";
import { useSpace } from "@/data/db/space";
import { lockApp, useCatalog, useGpu } from "@/data/queries";
import { errorText, median, shortName } from "@/domain/format";
import type { Render, Upscale } from "@/domain/library/render";
import { resolve } from "@/domain/looks/catalog";
import { ownedBy, runnable, triggersOf } from "@/domain/looks/loras";
import { toPass } from "@/domain/looks/setup";
import { inPicture } from "@/domain/people/cast";
import { facePeople, referenceAt, sideOf, toPlace, unplaced } from "@/domain/people/face";
import { plan, runCount, summary } from "@/domain/recipe/batch";
import { compose } from "@/domain/recipe/compose";
import { picturesIn, picturesOf } from "@/domain/recipe/pictures";
import { DRAFT_MP, legacyUnet, size, type Recipe } from "@/domain/recipe/recipe";
import { useJobs } from "@/state/jobs";
import { useTriggers } from "@/state/recipe";
import type { FaceOf } from "@/state/senders";
import { focusAtom, placeAtom, recipeAtom, rendersAtom } from "@/state/studio";
import { wide } from "@/ui/media";
import { notify } from "@/ui/notify";

/** The Upscale section's settings as what a job carries. */
export const upscaleOf = ({ upscale: { megapixels, prompt, denoise } }: Recipe): Upscale => ({
  megapixels,
  prompt,
  denoise,
});

/** Seconds one render of this model takes on this device: the median of the last 15 from as many pictures, or of any before
 * the first of those; null before the first of all. */
export function useRenderTime() {
  const recipe = useAtomValue(recipeAtom);
  const { unet } = recipe;
  const renders = useAtomValue(rendersAtom) ?? [];
  const all = renders.filter((r) => !r.reframe && (r.unet ?? legacyUnet(r.model)) === unet);
  const alike = all.filter((r) => (r.recipe ? picturesIn(r.recipe) : 0) === picturesIn(recipe));
  const times = (alike.length ? alike : all).slice(0, 15).map((r) => r.seconds);
  return times.length ? median(times) : null;
}

/** Why Generate cannot run, in a few words, or null when it can. */
function blockedBy(
  recipe: Recipe,
  catalog: ReturnType<typeof useCatalog>,
  { prompt, last, place }: { prompt: string; last?: string; place: "none" | "coming" | "gone" },
) {
  if (!catalog.catalog.models.length) return catalog.error ? "model list unavailable" : "loading models…";
  const family = resolve(recipe, catalog.catalog).family?.id;
  if (!family) return "pick a family for this model";
  if (!prompt) return "add a phrase to generate";
  const shown = picturesOf(recipe, catalog.catalog, { family, last: last ?? family, swaps: FACE_FAMILIES });
  if (shown.blocked) return shown.blocked;
  if (shown.place && place !== "none")
    return place === "coming"
      ? "the picture of the place is still being made"
      : "the picture of the place was deleted";
  // no face pass and no swap runs then, so nobody has to be told apart
  return shown.place || shown.drawn ? null : unplaced(recipe, !!shown.swapped);
}

export type Generate = ReturnType<typeof useGenerate>;

export function useGenerate() {
  const store = useStore();
  const space = useSpace();
  const recipe = useAtomValue(recipeAtom);
  const setFocus = useSetAtom(focusAtom);
  const catalog = useCatalog();
  const { gpu } = useGpu();
  const triggers = useTriggers();
  const { generate } = useJobs();
  const each = useRenderTime();
  const setups = useSetups();
  const notes = useLoraNotes();
  const finishing = recipe.finish && setups.find((s) => s.id === recipe.finish?.setup);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const prompt = compose(recipe, triggers);
  const runs = runCount(recipe);
  const seconds = each == null ? null : each * runs;
  const aspect = size(recipe.aspect, recipe.draft ? Math.min(recipe.mp, DRAFT_MP) : recipe.mp);
  const place = useAtomValue(placeAtom);
  const blocked = blockedBy(recipe, catalog, {
    prompt,
    last: finishing ? finishing.family : undefined,
    place,
  });

  /** One job per version and seed of `r`, sharing a batch; a draft renders small, `from` is the draft made big. */
  const send = async (
    r: Recipe,
    { draft, from, title }: { draft: boolean; from?: Render; title?: string },
  ): Promise<boolean> => {
    const sent = resolve(r, catalog.catalog);
    if (sending) return false;
    if (!sent.family) {
      // Generate says so beside its button; a draft's own has no room for it
      if (from)
        notify(
          catalog.error ? "The model list is unavailable." : "The models are still loading: try again.",
          { bad: true },
        );
      return false;
    }
    setError("");
    setSending(true);
    const active = runnable(r.loras, notes, sent.family.id);
    const words = triggersOf(r.loras, notes, sent.family.id); // this recipe's, which a draft made big need not share
    const characterName =
      r.cast
        .filter((c) => c.savedId)
        .map((c) => c.name)
        .join(" & ") || undefined; // the library filters by it
    const { width, height } = size(r.aspect, draft ? Math.min(r.mp, DRAFT_MP) : r.mp);
    const batch = crypto.randomUUID();
    const fin = r.finish && setups.find((s) => s.id === r.finish?.setup);
    const finish = fin && r.finish ? { ...toPass(fin), denoise: r.finish.strength } : null;
    const last = finish?.family ?? sent.family.id; // the head swap runs on the last pass's model
    const using = picturesOf(r, catalog.catalog, { family: sent.family.id, last, swaps: FACE_FAMILIES });
    const [face, own] = [using.swapped?.face, using.drawn?.face]; // the face photo, by how it gets in
    const facePass = using.place || own ? null : r.facePass; // it could take somebody else's face, or redraw theirs without the photo
    try {
      const shown = {
        swapped: face ? await loadFace(space, face) : undefined,
        drawn: own ? await loadFace(space, own) : undefined,
        place: using.place ? await loadImage(space, using.place) : undefined,
      };
      // one job per version and seed; stop_after rides on each, so the last one sent decides
      const jobs = plan(r, words).map((run) => ({ ...run, title }));
      // a photo gone from the device only means that face is told apart by where the person stands
      const photos = new Map<string, Promise<Blob | undefined>>(); // each face photo read once for the whole batch
      const photoOf = (id: string) => {
        let read = photos.get(id);
        if (!read) photos.set(id, (read = loadFace(space, id).catch(() => undefined)));
        return read;
      };
      // on a finish's model its LoRAs (and their words) go for everyone; otherwise each face gets the stack's and
      // its own character's
      const lorasOf = (savedId: string | null) => finish?.loras ?? ownedBy(r.loras, notes, last, savedId);
      const faceWords = finish
        ? triggersOf(
            finish.loras.map((l) => ({ ...l, on: true })),
            notes,
            finish.family,
          )
        : words;
      /** The face pass's people, when it runs and the picture has several. */
      const peopleOf = async (rec: Recipe): Promise<FaceOf[] | undefined> => {
        const people = facePass !== null && !face ? facePeople(rec, faceWords, lorasOf) : null;
        if (!people) return undefined;
        return Promise.all(
          people.map(async (p) => ({ person: p, photo: p.face ? await photoOf(p.face) : undefined })),
        );
      };
      for (const [i, run] of jobs.entries()) {
        const people = await peopleOf(run.recipe);
        const them = toPlace(run.recipe, !!face);
        const started = await generate(
          {
            unet: r.unet,
            family: sent.family.id,
            prompt: run.prompt,
            negative: sent.negative ? r.negative : "",
            width,
            height,
            seed: run.seed,
            steps: r.steps,
            cfg: r.cfg,
            loras: active,
            stop_after: r.stopAfter,
            finish,
            // more people than the pass tells apart: none, rather than every face redrawn with everyone's LoRAs
            face_pass: inPicture(run.recipe).length > 1 && !people ? null : facePass, // skipped under a face photo
            reference_at: face ? referenceAt(run.recipe) : null, // whose head the photo goes on
            ...(them ? { face_side: sideOf(them) } : {}),
          },
          {
            recipe: run.recipe,
            title: run.title,
            characterName,
            // oxlint-disable-next-line unicorn/no-thenable -- the field's name in jobs already stored on phones
            then: r.upscale.auto && !draft ? upscaleOf(r) : undefined,
            batch,
            draft,
            from,
            album: from ? from.album : r.album, // a draft made big stays in its draft's stack, and so its album
          },
          shown,
          people,
        );
        if (i === 0) setFocus(started.id);
      }
      if (!wide()) window.scrollTo({ top: 0, behavior: "smooth" }); // on a phone, up to the stage to watch it
      return true;
    } catch (e) {
      if (e instanceof Locked) lockApp();
      else {
        setError(errorText(e)); // beside Generate, out of sight of a draft's own button
        if (from) notify(`Could not render it again: ${errorText(e)}`, { bad: true });
      }
      return false;
    } finally {
      setSending(false);
    }
  };

  const submit = async () => {
    const r = store.get(recipeAtom); // as it is now, not as it was when this rendered
    if (!blocked) await send(r, { draft: r.draft });
  };
  /** A draft again at the size its recipe asks for, same seed: sharper, though the composition may shift. */
  const rerender = async (d: Render) => {
    if (d.recipe)
      await send(
        { ...d.recipe, draft: false, seed: d.seed, count: 1 },
        { draft: false, from: d, title: d.title },
      );
  };

  return {
    submit,
    rerender,
    sending,
    error: error || (catalog.error ? errorText(catalog.error) : ""),
    blocked,
    runs,
    seconds,
    cost: seconds != null && gpu ? (seconds * gpu.rate_per_hour) / 3600 : null,
    booting: gpu ? !gpu.booted : false,
    stopAfter: recipe.stopAfter,
    draft: recipe.draft,
    label:
      (recipe.draft ? "draft · " : "") +
      (summary(recipe) ?? `${shortName(recipe.unet)} · ${aspect.width}×${aspect.height}`) +
      (finishing ? ` → ${finishing.name}` : ""),
  };
}
