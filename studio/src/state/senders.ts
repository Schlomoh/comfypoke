// Starting a job: its images sealed and sent, what the server does not know of it kept (@/data/db/pending), and the job
// followed (`attach`, state/jobs.ts).
import {
  api,
  type AnimateRequest,
  type ExtendRequest,
  type ImageRef,
  type Request,
  type Started,
} from "@/data/api";
import { addPending } from "@/data/db/pending";
import { loadImage, loadVideo } from "@/data/db/renders";
import type { Space } from "@/data/db/space";
import { imageRef, withImages, type Transport } from "@/data/images";
import type { Sides } from "@/domain/library/extend";
import type { Frame } from "@/domain/library/frame";
import { wordsOf } from "@/domain/library/reframe";
import type { Edit, Enhance, JobMeta, Render, Upscale } from "@/domain/library/render";
import { ownModel, retouchOf } from "@/domain/looks/setup";
import type { FacePerson } from "@/domain/people/face";

/** A person of the face pass and their face photo, when they have one. */
export type FaceOf = { person: FacePerson; photo?: Blob };
/** What a render takes from pictures (domain/recipe/pictures.ts): the face photo either way, and the place. */
export type Shown = { swapped?: Blob; drawn?: Blob; place?: Blob };
const CLIP_LIMIT = 30 * 2 ** 20 - 64; // what the studio takes at once (images.py), less the seal
/** The images a clip is sent beside its start. */
type ClipImages = { references?: Blob[]; end?: Blob };
/** A frame as it was set: the cut, what the picture shows, and what is to be different in it. */
export type Framed = { box: Frame; past: boolean; said: string; different: string; strength: number };
type Send = { stopAfter?: boolean; signal: AbortSignal };
type Attach = (id: string, retry?: boolean, source?: string) => void;

export function createSenders(space: Space, attach: Attach) {
  /** A render. Its pictures go as image references, as do the face photos the face pass tells `people` apart by. */
  const generate = async (p: Request, meta: JobMeta, shown: Shown, people?: FaceOf[]) => {
    const r = await withImages(space, async (t) =>
      api.generate(t.wire, {
        ...p,
        ...(shown.swapped ? { reference: await imageRef(t, shown.swapped) } : {}),
        ...(shown.drawn ? { person: await imageRef(t, shown.drawn) } : {}),
        ...(shown.place ? { place: await imageRef(t, shown.place) } : {}),
        ...(people
          ? {
              face_people: await Promise.all(
                people.map(async ({ person: { text, loras, side }, photo }) => ({
                  text,
                  loras,
                  side,
                  ...(photo ? { face: await imageRef(t, photo) } : {}),
                })),
              ),
            }
          : {}),
      }),
    );
    await addPending(space, r.id, meta);
    attach(r.id);
    return r;
  };

  /** A clip, a new work like a render: from words, from the image it starts on (`meta.from`), which it is linked to, or from `references`, in the order the script counts them. */
  const animate = async (a: AnimateRequest, meta: JobMeta, { references = [], end }: ClipImages = {}) => {
    const png = meta.from && (await loadImage(space, meta.from.id));
    const r = await withImages(space, async (t) => {
      const [image, last] = [png && (await imageRef(t, png)), end && (await imageRef(t, end))];
      const refs = await Promise.all(references.map((b) => imageRef(t, b)));
      return api.animate(t.wire, { ...a, image, last, references: refs.length ? refs : undefined });
    });
    await addPending(space, r.id, meta);
    attach(r.id);
    return r;
  };

  /** The image goes to the studio, which runs graphs.upscale: SeedVR2, after a retouch when there is a prompt. */
  const upscale = async (r: Render, u: Upscale, stopAfter?: boolean): Promise<Started> => {
    const retouch = retouchOf(r, u);
    const png = await loadImage(space, r.id);
    const res = await withImages(space, async (t) =>
      api.upscale(t.wire, {
        image: await imageRef(t, png),
        megapixels: u.megapixels,
        seed: r.seed,
        retouch,
        stop_after: stopAfter,
      }),
    );
    await addPending(space, res.id, { upscaleOf: r, upscale: u });
    attach(res.id, true, r.id);
    return res;
  };

  /** A clip made sharper or smoother (graphs.enhance): a clip in the lineage of this one, which stays. */
  const enhance = async (r: Render, e: Enhance, stopAfter?: boolean) => {
    const clip = await loadVideo(space, r.id);
    if (clip.size > CLIP_LIMIT) throw new Error("this clip is over 30 MB, more than can be sent");
    const res = await withImages(space, async (t) =>
      api.enhance(t.wire, {
        ...e,
        clip: await imageRef(t, clip, r),
        seconds: r.video?.seconds ?? 0,
        stop_after: stopAfter,
      }),
    );
    await addPending(space, res.id, { upscaleOf: r, enhance: e });
    attach(res.id, true, r.id);
  };

  /** A part made to go with `r` and joined to it (graphs.part), a clip of its own beside it. */
  const extend = async (
    r: Render,
    e: ExtendRequest,
    { sides, part, signal }: { sides: Sides; part: NonNullable<JobMeta["part"]>; signal: AbortSignal },
  ) => {
    /** One side as the request names it, by whether a clip or a picture is there. */
    const side = async (
      t: Transport,
      at: Render | undefined,
      clip: "clip" | "next",
      image: "image" | "last",
    ) => {
      if (!at) return {};
      if (!at.video) return { [image]: await imageRef(t, await loadImage(space, at.id)) };
      const mp4 = await loadVideo(space, at.id);
      if (mp4.size > CLIP_LIMIT) throw new Error("a clip is over 30 MB, more than can be sent");
      return { [clip]: await imageRef(t, mp4, at) };
    };
    const res = await withImages(space, async (t) => {
      const ends = {
        ...(await side(t, sides.first, "clip", "image")),
        ...(await side(t, sides.last, "next", "last")),
      };
      const { reminder } = sides;
      const reference = reminder && { reference: await imageRef(t, await loadImage(space, reminder.id)) };
      signal.throwIfAborted(); // closed while it was sent: nothing is started
      return api.extend(t.wire, { ...e, ...ends, ...reference });
    });
    await addPending(space, res.id, { continueOf: r, part });
    attach(res.id, true, r.id);
  };

  /** A frame cut out of a render, drawn, sharpened or changed (graphs.reframe): a picture of its own beside it. */
  const reframe = async (
    r: Render,
    cut: { image: Blob; blank?: Blob },
    f: Framed,
    { stopAfter, signal }: Send,
  ) => {
    const { box, past, different, strength } = f;
    const changed = different.trim();
    const words = past || changed ? wordsOf(f) : "";
    const res = await withImages(space, async (t) => {
      const image = await imageRef(t, cut.image);
      const blank = cut.blank && (await imageRef(t, cut.blank));
      signal.throwIfAborted(); // closed while it was sent: nothing is started
      return api.reframe(t.wire, {
        image,
        blank,
        prompt: words,
        change: changed ? { ...ownModel(r), prompt: words, denoise: strength } : null,
        stop_after: stopAfter,
      });
    });
    const made = {
      box,
      ...(f.said.trim() ? { said: f.said.trim() } : {}),
      ...(changed ? { different: changed, strength } : {}),
    };
    await addPending(space, res.id, { reframeOf: r, reframe: made });
    attach(res.id, true, r.id);
    return res;
  };

  /** An edit of a render (a repaint, People): `send` starts it with the render's image as sent; the result links back
   * to it in its lineage. */
  const edit = async (r: Render, e: Edit, send: (t: Transport, image: ImageRef) => Promise<Started>) => {
    const png = await loadImage(space, r.id);
    const res = await withImages(space, async (t) => send(t, await imageRef(t, png)));
    await addPending(space, res.id, { editOf: r, edit: e });
    attach(res.id, true, r.id);
    return res;
  };

  return { generate, animate, upscale, enhance, extend, reframe, edit };
}
