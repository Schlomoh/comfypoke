import type { JobMeta, Params, Render } from "@/domain/library/render";
// What a finished job becomes in the library: a render of its own, or a new image linked back to its source.
import { shownIn } from "@/domain/people/people-in";

/** Framed anew: another picture to match a face on, in the words it was drawn with when it was. A photo only cut or sharpened is
 * still the photo; drawn on, it is what the job made of it. */
function framedAnew(from: Render, { prompt, unet, steps, cfg, seed }: Params): Partial<Render> {
  const people = shownIn(from); // who an edit put in would go with the edit
  const own = { faceMatch: undefined, ...(people.length ? { shown: people } : {}) };
  if (!prompt) return { ...own, uploaded: from.uploaded };
  return { ...own, prompt, ...(from.uploaded ? { unet, steps, cfg, seed } : {}) };
}

/** An upscale, an edit or a picture framed anew is a new image with its source's record, its own size, and a link back. */
type Finished = { id: string; params: Params; seconds: number; size: { width: number; height: number } };

/** A clip that went on: the record of the one before, with the part, and what that was made with. */
function longer(from: Render, { total, ...part }: NonNullable<JobMeta["part"]>, made: Finished): Render {
  const { unet, steps, loras, seed, video } = made.params;
  const own = recordOf(made, { upscaleOf: from });
  return {
    ...own,
    unet,
    steps,
    loras,
    seed,
    video: { ...from.video, ...video, script: from.video?.script, seconds: total },
    continued: [...(from.continued ?? []), part],
  };
}

export function recordOf({ id, params, seconds, size }: Finished, meta: JobMeta): Render {
  const createdAt = Date.now();
  if (meta.continueOf && meta.part) return longer(meta.continueOf, meta.part, { id, params, seconds, size });
  const from = meta.upscaleOf ?? meta.editOf ?? meta.reframeOf;
  if (from)
    return {
      ...from,
      id,
      createdAt,
      seconds,
      ...size,
      source: from.id,
      uploaded: meta.upscaleOf ? from.uploaded : undefined, // an upscale of a photo is still the photo; an edit is a render
      upscale: meta.upscale,
      enhance: meta.enhance,
      edit: meta.edit,
      reframe: meta.reframe,
      ...(meta.reframeOf ? framedAnew(from, params) : {}),
      // an edit's own: what it ran with, which need not be its source's model
      ...(meta.editOf
        ? (({ unet, family, steps, cfg, loras, reference, seed }) => ({
            unet,
            family,
            steps,
            cfg,
            loras,
            reference,
            seed,
          }))(params)
        : {}),
      best: false,
      passed: undefined,
      title: undefined,
      notes: undefined,
      // a new image: not its source's draft, batch or finish
      ...(meta.editOf ? { finish: undefined } : {}),
      draft: undefined,
      batch: undefined,
      recipe: from.recipe && { ...from.recipe, draft: false }, // Reuse on it must not turn draft mode on
    };
  return {
    ...params,
    id,
    createdAt,
    seconds,
    ...size,
    recipe: meta.recipe,
    characterName: meta.characterName,
    title: meta.title,
    batch: meta.batch,
    album: meta.album,
    draft: meta.draft || undefined,
    source: meta.from?.id,
  };
}
