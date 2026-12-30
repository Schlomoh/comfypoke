// Going on with a finished clip (features/library/continue-sheet.tsx): from which clip, sampled how, how long it gets, and what
// H3 is told of the next part. The server draws the part from the clip's last frames and joins the two (graphs.extend).
import type { Clip, Render } from "@/domain/library/render";
import type { VideoModel } from "@/domain/looks/catalog";
import { cap, verbatim } from "@/domain/recipe/compose";

/** The clip a part goes after: one made sharper or smoother goes on from the clip it was made of, as H3 drew that. */
export function clipBefore(r: Render, all: readonly Render[]) {
  const seen = new Set<string>();
  let at: Render | undefined = r;
  while (at?.enhance && !seen.has(at.id)) {
    seen.add(at.id);
    const { source }: Render = at;
    at = all.find((x) => x.id === source);
  }
  return at?.video && !at.enhance ? at : undefined;
}

/** How long a clip gets with a part of `seconds`: less than both, as the part begins with the clip's last frames again. */
export const lengthWith = (clip: Clip, seconds: number, { adds }: NonNullable<VideoModel["extend"]>) =>
  clip.seconds + (adds[seconds] ?? 0);

/** What the part is sampled with: what the clip was, LoRAs included. `own` is false when its checkpoint is gone or draws only
 * from references: then the deploy's own, without the LoRAs, which were made to go with the other. `there`: the LoRAs on the
 * volume, as one may be gone. */
export function samplingOf(r: Render, video: VideoModel, there: readonly string[]) {
  const { turbo, quality, sampler, scheduler } = r.video ?? {};
  if (video.models.some((m) => m.file === r.unet && m.frames))
    return {
      own: true,
      unet: r.unet,
      steps: r.steps,
      turbo: turbo ?? quality !== "best", // the first clips kept only the quality's name
      sampler: sampler ?? video.samplers[0],
      scheduler: scheduler ?? video.schedulers[0],
      loras: r.loras.filter((l) => there.includes(l.name)),
    };
  const usual = video.qualities.find((q) => q.turbo) ?? video.qualities[0];
  return {
    own: false,
    unet: video.unet,
    steps: usual.steps,
    turbo: usual.turbo,
    sampler: video.samplers[0],
    scheduler: video.schedulers[0],
    loras: [],
  };
}

const heard = (script: string | undefined, field: string) =>
  new RegExp(`${field}:\\s*([^]*?)\\s*(?:\\n\\n|$)`).exec(script ?? "")?.[1];

/** What H3 reads of the part: that it is the same shot, what happens in it, and what is heard as it was. `lead`: the LoRAs'
 * trigger words. */
export function scriptAfter(clip: Clip, text: string, lead: readonly string[]) {
  const words = [
    ...lead.map((t) => `${verbatim(t)}.`),
    "The same shot goes on without a cut, with the same people, clothes, place and light.",
    `${cap(verbatim(text))}.`,
  ];
  return [
    `integrated_multimodal_description: [Shot 1] ${words.join(" ")}`,
    `overall_soundscape: ${heard(clip.script, "overall_soundscape") || "Natural ambient sound that fits the scene."}`,
    `non_diegetic_music: ${heard(clip.script, "non_diegetic_music") || "N/A"}`,
  ].join("\n\n");
}
