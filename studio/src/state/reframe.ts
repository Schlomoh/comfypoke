// Framing a picture anew: the frame cut out here, then drawn, sharpened or changed on the GPU, or kept as it was cut.
import { useStore } from "jotai";

import { Locked } from "@/data/api";
import { saveRender } from "@/data/db/renders";
import { useSpace } from "@/data/db/space";
import { cutOut } from "@/data/frame";
import { lockApp } from "@/data/queries";
import { errorText } from "@/domain/format";
import { asIs, type Pair } from "@/domain/library/pair";
import { recordOf } from "@/domain/library/record";
import { workOn } from "@/domain/library/reframe";
import type { Render } from "@/domain/library/render";
import type { Move } from "@/domain/recipe/camera-move";
import { paired, unpaired } from "@/domain/recipe/restore";
import { useJobs } from "@/state/jobs";
import type { Framed } from "@/state/senders";
import { comingAtom, recipeAtom, rendersAtom, tabAtom, viewerAtom } from "@/state/studio";
import { notify } from "@/ui/notify";

type How = { signal: AbortSignal; cutOnly?: boolean };
type Size = { width: number; height: number };
/** `land`: the end is made into a picture as well, for the clip to end on. `move`: how the camera goes there. `done`: what
 * was made in this layer already, by its frame and words. */
type Both = Pair<Framed> & How & { size: Size; done: Map<string, string>; land: boolean; move: Move | null };

const cutsOnly = (f: Framed) => !workOn(f, f).any;
const failed = (e: unknown, signal: AbortSignal) => {
  if (signal.aborted) return false; // closed: it was called off
  if (e instanceof Locked) lockApp();
  else notify(`Could not reframe it: ${errorText(e)}`, { bad: true });
  return false;
};

export function useReframe() {
  const store = useStore();
  const space = useSpace();
  const { reframe } = useJobs();

  /** The cut as it is, a picture of its own at once. */
  const keep = async (r: Render, photo: Blob, f: Framed, signal: AbortSignal) => {
    const { image } = await cutOut(photo, f, true);
    signal.throwIfAborted();
    const size = { width: f.box.w, height: f.box.h };
    const done = { id: crypto.randomUUID(), params: { ...r, prompt: "" }, seconds: 0, size };
    const record = recordOf(done, {
      reframeOf: r,
      reframe: { box: f.box, ...(f.said.trim() ? { said: f.said.trim() } : {}) },
    });
    await saveRender(space, record, image);
    return record.id;
  };

  const start = async (r: Render, photo: Blob, f: Framed, signal: AbortSignal) => {
    const { stopAfter } = store.get(recipeAtom);
    return (await reframe(r, await cutOut(photo, f), f, { stopAfter, signal })).id;
  };

  /** Makes it and says where it goes. Whether it was started, or kept; `signal` stops it before that. */
  const make = async (r: Render, photo: Blob, f: Framed, { signal, cutOnly }: How) => {
    try {
      if (cutOnly || cutsOnly(f)) {
        const id = await keep(r, photo, f, signal);
        notify("Cut out: in the lineage of the image it was made from", {
          action: { label: "View", run: () => store.set(viewerAtom, id) },
        });
        return true;
      }
      await start(r, photo, f, signal);
      notify("Reframing: it comes in beside this image");
      return true;
    } catch (e) {
      return failed(e, signal);
    }
  };

  /** Makes the image a clip starts on, and the one it ends on when it is to land there, and sets the next clip to go that way. */
  const makePair = async (r: Render, photo: Blob, { size, signal, done, land, move, ...f }: Both) => {
    /** One of the two, or the one made of the same frame and words when the other failed before. */
    const one = async (t: Framed) => {
      if (asIs(t, size)) return r.id;
      const as = JSON.stringify([t.box, t.said, t.different, t.strength]);
      const had = done.get(as);
      if (had && (store.get(comingAtom).has(had) || store.get(rendersAtom)?.some((x) => x.id === had)))
        return had;
      const id = await (cutsOnly(t) ? keep(r, photo, t, signal) : start(r, photo, t, signal));
      done.set(as, id);
      return id;
    };
    try {
      const ends = { start: await one(f.start), end: land ? await one(f.end) : null };
      signal.throwIfAborted(); // what is made already comes in as a picture of its own
      const [before, tab] = [store.get(recipeAtom), store.get(tabAtom)];
      const made = paired(before, ends, { move, different: f.end.different });
      store.set(recipeAtom, made);
      store.set(viewerAtom, null);
      store.set(tabAtom, "prompt");
      notify("The next clip starts there: see What happens and Camera", {
        action: {
          label: "Undo",
          run: () => {
            store.set(recipeAtom, (x) => unpaired(x, before, made));
            store.set(tabAtom, tab);
          },
        },
      });
      return true;
    } catch (e) {
      return failed(e, signal);
    }
  };
  return { make, makePair };
}
