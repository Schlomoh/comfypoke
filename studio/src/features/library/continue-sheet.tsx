// Continue: a part made to go with a finished clip, in one clip with it. What happens in it, on which side, how long, what it
// ends on or begins with there, and which picture it is reminded with of who is in it.
import { useAtom, useAtomValue, useStore } from "jotai";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Locked } from "@/data/api";
import { useLoraNotes } from "@/data/db/lora-notes";
import { useThumb } from "@/data/db/renders";
import { lockApp, useCatalog, useGpu } from "@/data/queries";
import { duration, errorText } from "@/domain/format";
import {
  canMeet,
  checkpointOf,
  clipBefore,
  lengthWith,
  samplingOf,
  scriptOf,
  type Sides,
} from "@/domain/library/extend";
import type { Clip, Render } from "@/domain/library/render";
import type { VideoModel } from "@/domain/looks/catalog";
import { firstGuess } from "@/domain/recipe/clip";
import { ImageSource } from "@/features/prompt/image-source";
import { useJobs } from "@/state/jobs";
import { continueAtom, recipeAtom, rendersAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Labeled, Textarea } from "@/ui/field";
import { Sheet } from "@/ui/modal";
import { notify } from "@/ui/notify";
import { Segmented } from "@/ui/segmented";
import { Heading, Note } from "@/ui/text";

type Clipped = Render & { video: Clip };
type Offered = VideoModel & { extend: NonNullable<VideoModel["extend"]> };

const SIDES = [
  { value: "after", label: "After it" },
  { value: "before", label: "Before it" },
] as const;

type PickedProps = {
  label: string;
  picked?: Render;
  note: string;
  offer?: (r: Render) => boolean;
  onPick: (id: string | null) => void;
  children?: ReactNode; // more ways to one
};

/** A picture or a clip that was picked, or the ways to one. */
function Picked({ label, picked, note, offer, onPick, children }: PickedProps) {
  const url = useThumb(picked?.id ?? "");
  return (
    <div className="flex flex-col gap-1.5">
      <Heading>{label}</Heading>
      {picked ? (
        <div className="flex items-center gap-3">
          <div className="size-16 shrink-0 border border-line bg-panel">
            {url && <img src={url} alt="" className="size-full object-cover" />}
          </div>
          <Note className="min-w-0 flex-1">{note}</Note>
          <Button variant="icon" size="square" onClick={() => onPick(null)} aria-label={`${label}: nothing`}>
            ×
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {children}
          <ImageSource title={label} onPick={onPick} offer={offer} />
        </div>
      )}
    </div>
  );
}

function Body({ clip, video, onClose }: { clip: Clipped; video: Offered; onClose: () => void }) {
  const store = useStore();
  const notes = useLoraNotes();
  const { gpu } = useGpu();
  const { extend } = useJobs();
  const { catalog } = useCatalog();
  const all = useAtomValue(rendersAtom) ?? [];
  const [text, setText] = useState("");
  const [side, setSide] = useState<(typeof SIDES)[number]["value"]>("after");
  const [seconds, setSeconds] = useState(video.seconds[0]);
  const [otherId, setOther] = useState<string | null>(null);
  const [reminderId, setReminder] = useState<string | null>(clip.id); // a clip's picture is its first frame
  const [busy, setBusy] = useState(false);
  const closed = useRef(new AbortController());
  useEffect(() => {
    const c = new AbortController();
    closed.current = c;
    return () => c.abort();
  }, []);

  const other = all.find((r) => r.id === otherId);
  const takes = checkpointOf(clip, video)?.references;
  const reminder = takes ? all.find((r) => r.id === reminderId) : undefined;
  const before = side === "before";
  const sides: Sides = before
    ? { first: other, last: clip, reminder }
    : { first: clip, last: other, reminder };
  const { own, ...how } = samplingOf(clip, video, catalog.loras, !!reminder);
  const total = lengthWith([clip, ...(other?.video ? [other] : [])], seconds, video.extend);
  const tooLong = total > video.extend.longest;
  const time = firstGuess(seconds, how.steps, clip);
  const cost = gpu ? ` · $${((time * gpu.rate_per_hour) / 3600).toFixed(2)}` : "";

  const go = async () => {
    setBusy(true);
    const { signal } = closed.current;
    const said = text.trim();
    const lead = how.loras.flatMap((l) => notes.find((n) => n.name === l.name)?.trigger.trim() || []);
    const part = { text: said, seconds, total, ...(before && { before }), ...(other && { other: other.id }) };
    try {
      const { stopAfter } = store.get(recipeAtom);
      const script = scriptOf(clip.video, said, sides, lead);
      await extend(
        clip,
        { ...how, prompt: said, script, seconds, stop_after: stopAfter },
        { sides, part, signal },
      );
      notify("Continuing: the longer clip comes in beside this one");
      if (!signal.aborted) onClose();
    } catch (e) {
      if (signal.aborted) return;
      setBusy(false);
      if (e instanceof Locked) lockApp();
      else notify(`Could not continue it: ${errorText(e)}`, { bad: true });
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <Segmented value={side} options={SIDES} onChange={setSide} title="Where the part goes" />
      <Labeled label={before ? "What happens before" : "What happens next"}>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            before
              ? "she comes around the corner and stops"
              : "she laughs, turns around and walks off down the street"
          }
          className="max-h-40"
        />
      </Labeled>
      <Segmented
        value={seconds}
        options={video.seconds.map((s) => ({ value: s, label: `${s} s` }))}
        onChange={setSeconds}
        title="How long the part is made"
      />
      <Picked
        label={before ? "Starts from" : "Ends on"}
        picked={other}
        note={
          other?.video ? "Both clips become one, with the part between them." : "Cut to the clip's shape."
        }
        offer={(r) => canMeet(clip, r)}
        onPick={setOther}
      />
      {!other && <Note>Optional: a picture, or another clip of the same size.</Note>}
      {takes ? (
        <Picked
          label="Who is in it"
          picked={reminder}
          note="A picture the face, hair and clothes are kept by."
          onPick={setReminder}
        >
          <Button onClick={() => setReminder(clip.id)}>The clip's first frame</Button>
        </Picked>
      ) : (
        <Note>
          The model takes no picture to keep the face by: who is turned away where the part starts can come
          back changed.
        </Note>
      )}
      <Note tone={tooLong ? "warn" : undefined}>
        {tooLong
          ? `That would be ${Math.round(total)} s: a clip can get up to ${video.extend.longest}.`
          : `${Math.round(total)} s in one clip, as the part repeats a second of each clip it meets. About ${duration(time)}${cost}. This clip stays as it is.`}
      </Note>
      {!own && (
        <Note>
          The model this clip was made with cannot do this
          {takes && !reminder ? " without a picture of who is in it" : ""}: H3's own does, without the LoRAs.
        </Note>
      )}
      <Button variant="primary" disabled={busy || tooLong || !text.trim()} onClick={() => void go()}>
        {busy ? "Sending…" : "Continue"}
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
      {clip?.video && video?.extend && (
        <Body
          key={clip.id}
          clip={{ ...clip, video: clip.video }}
          video={{ ...video, extend: video.extend }}
          onClose={close}
        />
      )}
    </Sheet>
  );
}
