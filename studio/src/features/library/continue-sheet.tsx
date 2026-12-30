// Continue: another part after a finished clip, in one clip with it. What happens next, how long, and what it comes to.
import { useAtom, useAtomValue, useStore } from "jotai";
import { useState } from "react";

import { Locked } from "@/data/api";
import { useLoraNotes } from "@/data/db/lora-notes";
import { lockApp, useCatalog, useGpu } from "@/data/queries";
import { duration, errorText } from "@/domain/format";
import { clipBefore, lengthWith, samplingOf, scriptAfter } from "@/domain/library/extend";
import type { Render } from "@/domain/library/render";
import type { VideoModel } from "@/domain/looks/catalog";
import { firstGuess } from "@/domain/recipe/clip";
import { useJobs } from "@/state/jobs";
import { continueAtom, recipeAtom, rendersAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Labeled, Textarea } from "@/ui/field";
import { Sheet } from "@/ui/modal";
import { notify } from "@/ui/notify";
import { Segmented } from "@/ui/segmented";
import { Note } from "@/ui/text";

type Offered = VideoModel & { extend: NonNullable<VideoModel["extend"]> };

function Body({ clip, video, onClose }: { clip: Render; video: Offered; onClose: () => void }) {
  const store = useStore();
  const notes = useLoraNotes();
  const { gpu } = useGpu();
  const { extend } = useJobs();
  const { catalog } = useCatalog();
  const [text, setText] = useState("");
  const [seconds, setSeconds] = useState(video.seconds[0]);
  const [busy, setBusy] = useState(false);

  const before = clip.video ?? { seconds: 0 };
  const { own, ...how } = samplingOf(clip, video, catalog.loras);
  const total = lengthWith(before, seconds, video.extend);
  const tooLong = total > video.extend.longest;
  const time = firstGuess(seconds, how.steps, clip);
  const cost = gpu ? ` · $${((time * gpu.rate_per_hour) / 3600).toFixed(2)}` : "";

  const go = async () => {
    setBusy(true);
    const said = text.trim();
    const lead = how.loras.flatMap((l) => notes.find((n) => n.name === l.name)?.trigger.trim() || []);
    try {
      const { stopAfter } = store.get(recipeAtom);
      const script = scriptAfter(before, said, lead);
      await extend(
        clip,
        { ...how, prompt: said, script, seconds, stop_after: stopAfter },
        { text: said, seconds, total },
      );
      notify("Continuing: the longer clip comes in beside this one");
      onClose();
    } catch (e) {
      setBusy(false);
      if (e instanceof Locked) lockApp();
      else notify(`Could not continue it: ${errorText(e)}`, { bad: true });
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <Labeled label="What happens next">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="she laughs, turns around and walks off down the street"
          className="max-h-40"
        />
      </Labeled>
      <Segmented
        value={seconds}
        options={video.seconds.map((s) => ({ value: s, label: `${s} s` }))}
        onChange={setSeconds}
        title="How long the part is made"
      />
      <Note tone={tooLong ? "warn" : undefined}>
        {tooLong
          ? `That would be ${Math.round(total)} s: a clip can get up to ${video.extend.longest}.`
          : `${Math.round(before.seconds)} s → ${Math.round(total)} s in one clip, as the part starts on the last second of this one. About ${duration(time)}${cost}.`}
      </Note>
      {!own && (
        <Note>The model this clip was made with cannot go on from it: H3's own does, without the LoRAs.</Note>
      )}
      <Note>This clip stays as it is. Faces can drift a little with every part.</Note>
      <Button variant="primary" disabled={busy || tooLong || !text.trim()} onClick={() => void go()}>
        Continue
      </Button>
    </div>
  );
}

/** Open for the clip in continueAtom. */
export function ContinueSheet() {
  const [id, setId] = useAtom(continueAtom);
  const { video } = useCatalog().catalog;
  const all = useAtomValue(rendersAtom) ?? [];
  const asked = all.find((r) => r.id === id);
  const clip = asked && clipBefore(asked, all);
  const close = () => setId(null);
  return (
    <Sheet open={!!clip && !!video?.extend} onClose={close} title="Continue the clip">
      {clip && video?.extend && (
        <Body key={clip.id} clip={clip} video={{ ...video, extend: video.extend }} onClose={close} />
      )}
    </Sheet>
  );
}
