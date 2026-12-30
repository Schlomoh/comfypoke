// A part made to go with a finished clip (features/library/continue-sheet.tsx): with which clip, sampled how, how long all of it
// gets, and what H3 is told. The server draws the part from where it meets the clips and joins them (graphs.part).
import { isPicture, type Clip, type Render } from "@/domain/library/render";
import type { VideoModel } from "@/domain/looks/catalog";
import { cap, verbatim } from "@/domain/recipe/compose";

type Extend = NonNullable<VideoModel["extend"]>;

/** The clip a part goes with: of one made sharper or smoother the clip it was made of, as H3 drew that. */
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

/** Whether a part can have `r` on its other side: any picture, which is cut to the clip's shape, or another clip of its size. */
export const canMeet = (clip: Render, r: Render) =>
  isPicture(r) || (r.id !== clip.id && !r.enhance && r.width === clip.width && r.height === clip.height);

/** How long the clips get with a part of `seconds`: it draws the edge of each again, which is cut off. A clip made in one go is
 * recorded by its nominal seconds, a joined one by its real ones. */
export const lengthWith = (clips: readonly Render[], seconds: number, { lengths, overlap }: Extend) =>
  clips.reduce((sum, { video, continued }) => {
    const said = video?.seconds ?? 0;
    return sum + (continued ? said : (lengths[said] ?? said)) - overlap;
  }, lengths[seconds] ?? 0);

/** The clip's checkpoint, or its last part's, while it is on the volume. */
export const checkpointOf = (r: Render, video: VideoModel) =>
  video.models.find((m) => m.file === (r.continued?.at(-1) ?? r).unet);

/** What the part is sampled with: what the clip was, or its last part, LoRAs included. `own` is false when that checkpoint is
 * gone or cannot do it: one that draws from references has to be `reminded` with a picture, and any other cannot be. Then it is
 * the deploy's own, without the LoRAs, which were made to go with the other. `there`: the LoRAs on the volume, as one may be gone. */
export function samplingOf(r: Render, video: VideoModel, there: readonly string[], reminded: boolean) {
  const last = r.continued?.at(-1) ?? r;
  const { turbo, quality, sampler, scheduler } = last.video ?? {};
  if (checkpointOf(r, video)?.[reminded ? "references" : "frames"])
    return {
      own: true,
      unet: last.unet,
      steps: last.steps,
      turbo: turbo ?? quality !== "best", // the first clips kept only the quality's name
      sampler: sampler ?? video.samplers[0],
      scheduler: scheduler ?? video.schedulers[0],
      loras: last.loras.filter((l) => there.includes(l.name)),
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
  new RegExp(
    `${field}:\\s*(?!overall_soundscape:|non_diegetic_music:)([^]*?)\\s*(?:\\n\\n|\\n\\s*(?:overall_soundscape|non_diegetic_music):|$)`,
  ).exec(script ?? "")?.[1];

/** What the part has on each side, and the picture it is reminded with of who is in it: H3 sees only the clip's last second, and
 * who is turned away then comes back as somebody else. */
export type Sides = { first?: Render; last?: Render; reminder?: Render };

/** What H3 reads of the part: that it is one shot with what it meets, what happens in it, and the clip's sound. `lead`: the
 * LoRAs' trigger words. <Picture 1> is the reminder, or else the picture on a side, whose line at the start the server writes. */
export function scriptOf(
  clip: Clip,
  text: string,
  { first, last, reminder }: Sides,
  lead: readonly string[],
) {
  const said = cap(verbatim(text));
  const from = !reminder && first && isPicture(first);
  const to = !reminder && last && isPicture(last);
  const words = [
    ...lead.map((t) => `${verbatim(t)}.`),
    from ? "The scene shown in <Picture 1> continues." : "",
    `${first?.video ? "The same shot goes on" : "One shot"} without a cut, with the same people, clothes, place and light.`,
    reminder ? "It shows <Subject 1>." : "",
    said && `${said}.`,
    to ? "By the end it arrives at the scene shown in <Picture 1>." : "",
  ];
  const shot = `[Shot 1] ${words.filter(Boolean).join(" ")}`;
  const described = reminder
    ? [
        "subject_definitions:\n<Subject 1> is whoever is seen in <Picture 1>.",
        `summary:\n[reference generation] The target video shows <Subject 1>.${said && ` ${said}.`}`,
        "retention_analysis:\n<Subject 1> (appears in [Shot 1]): fully_preserved - the face, hair and clothes are retained.",
        `detailed_description:\n${shot}`,
      ]
    : [`integrated_multimodal_description: ${shot}`];
  return [
    ...described,
    `overall_soundscape: ${heard(clip.script, "overall_soundscape") || "Natural ambient sound that fits the scene."}`,
    `non_diegetic_music: ${heard(clip.script, "non_diegetic_music") || "N/A"}`,
  ].join("\n\n");
}
