// Framing a picture anew: the frame cut out here, then drawn, sharpened or changed on the GPU, or kept as it was cut.
import { useStore } from "jotai";

import { Locked } from "@/data/api";
import { saveRender } from "@/data/db/renders";
import { useSpace } from "@/data/db/space";
import { cutOut } from "@/data/frame";
import { lockApp } from "@/data/queries";
import { errorText } from "@/domain/format";
import { recordOf } from "@/domain/library/record";
import { workOn } from "@/domain/library/reframe";
import type { Render } from "@/domain/library/render";
import { useJobs } from "@/state/jobs";
import type { Framed } from "@/state/senders";
import { recipeAtom, viewerAtom } from "@/state/studio";
import { notify } from "@/ui/notify";

type How = { signal: AbortSignal; cutOnly?: boolean };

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

  /** Makes it and says where it goes. Whether it was started, or kept; `signal` stops it before that. */
  const make = async (r: Render, photo: Blob, f: Framed, { signal, cutOnly }: How) => {
    try {
      if (cutOnly || !workOn(f, f).any) {
        const id = await keep(r, photo, f, signal);
        notify("Cut out: in the lineage of the image it was made from", {
          action: { label: "View", run: () => store.set(viewerAtom, id) },
        });
        return true;
      }
      await reframe(r, await cutOut(photo, f), f, { stopAfter: store.get(recipeAtom).stopAfter, signal });
      notify("Reframing: it comes in beside this image");
      return true;
    } catch (e) {
      if (signal.aborted) return false;
      if (e instanceof Locked) lockApp();
      else notify(`Could not reframe it: ${errorText(e)}`, { bad: true });
      return false;
    }
  };
  return { make };
}
