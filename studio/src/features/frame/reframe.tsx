// Reframe: a picture framed anew, closer or past its edges, and what is different in it; or a clip's start framed on it, with
// where its camera ends.
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useMemo, useRef, useState } from "react";

import { useObjectUrl } from "@/data/db/renders";
import { useCatalog, useGpu } from "@/data/queries";
import { lineage } from "@/domain/library/lineage";
import { asIs, framesBlocked, moveTo, moveToward, pairBlocked, type End } from "@/domain/library/pair";
import { framed, pictureSaid, reframeBlocked, workOn } from "@/domain/library/reframe";
import type { Render } from "@/domain/library/render";
import { sayMove } from "@/domain/recipe/camera-move";
import { cap } from "@/domain/recipe/compose";
import { FrameLayer, type Opened } from "@/features/frame/frame-layer";
import { FrameView } from "@/features/frame/frame-view";
import { SHAPES, useFraming } from "@/features/frame/use-framing";
import { useReframe } from "@/state/reframe";
import { reframeAtom, rendersAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Input, Labeled, LineArea, Textarea } from "@/ui/field";
import { Segmented } from "@/ui/segmented";
import { SliderRow } from "@/ui/slider";
import { Note } from "@/ui/text";

const WHAT = [
  { value: "one", label: "One picture" },
  { value: "pair", label: "Start of a clip" },
] as const;
const WHICH = [
  { value: "start", label: "Start" },
  { value: "end", label: "Camera ends here" },
] as const;

type Props = { render: Render; opened: Opened; pair: boolean; onClose: () => void };

function Body({ render, opened: { photo, size }, pair: asPair, onClose }: Props) {
  const url = useObjectUrl(photo);
  const all = useAtomValue(rendersAtom);
  const { gpu } = useGpu();
  const { video } = useCatalog().catalog;
  const { make, makePair } = useReframe();
  const [pair, setPair] = useState(asPair);
  const [which, setWhich] = useState<End>("start");
  const [land, setLand] = useState(false); // on the second frame exactly, made into a picture as well
  const [there, setThere] = useState("");
  const at = pair ? which : "start";
  const f = useFraming(size, at);
  const known = useMemo(() => pictureSaid(lineage(all ?? [], render.id).chain), [all, render.id]);
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const said = typed ?? known;

  const asked = (k: End) => ({ ...f.cuts[k], ...f.takes[k], said });
  const [start, end] = [asked("start"), asked("end")];
  const take = pair && at === "end" ? end : start;
  const { box, past, different } = take;
  const work = workOn(take, take);
  const aims = pair && at === "end" && !land; // this frame says where the camera goes, and makes nothing
  const whole = pair && asIs(take, size);
  const making = pair ? [start, ...(land ? [end] : [])].filter((t) => !asIs(t, size)) : [take];
  const out = work.any ? framed(box) : { width: box.w, height: box.h };
  const seconds = making.map((t) => workOn(t, t).seconds).reduce((a, b) => a + b, 0);
  const cost = gpu ? ` · $${((seconds * gpu.rate_per_hour) / 3600).toFixed(3)}` : "";
  const byFrame = f.touched || land; // the second frame as it was put there says nothing
  const move = byFrame ? moveTo({ start: start.box, end: end.box }, there) : moveToward(there);
  const blocked = (() => {
    if (!pair) return reframeBlocked(take, size, take);
    return land ? pairBlocked({ start, end }, size) : framesBlocked({ start, end }, size, move);
  })();
  const words = making.some((t) => t.past || t.different.trim());
  const result = (() => {
    if (aims && !move) return "Set the frame where the camera ends, or leave it: no move is then said";
    if (aims && move) return `${cap(sayMove(move))}: a direction, not an exact frame`;
    return whole ? "This picture as it is" : `${box.w}×${box.h} → ${out.width}×${out.height}`;
  })();
  const facts = [
    result,
    seconds ? `about ${seconds} s${pair && land ? " for both" : ""}${cost}` : "no GPU",
  ].join(" · ");

  const one = work.any ? "Reframe" : "Cut it out";
  const more = (() => {
    if (pair && land && !end.different.trim())
      return ". The same moment twice makes people go back to how they were: say what has happened by then.";
    return different.trim() && !aims ? ". A change redraws faces too: less strength keeps them." : "";
  })();

  const closed = useRef(new AbortController());
  const made = useRef(new Map<string, string>());
  useEffect(() => {
    const c = new AbortController();
    closed.current = c;
    return () => c.abort();
  }, []);
  const go = async (cutOnly = false) => {
    const { signal } = closed.current;
    setBusy(true);
    const done = pair
      ? await makePair(render, photo, { start, end, size, signal, done: made.current, land, move })
      : await make(render, photo, take, { signal, cutOnly });
    if (signal.aborted) return; // another image may be open by now
    if (done) onClose();
    else setBusy(false);
  };
  return (
    <>
      {url && (
        <FrameView
          src={url}
          size={f.room}
          place={{ ...f.room, ...size }}
          frame={f.takes[at].frame}
          other={pair ? f.takes[at === "start" ? "end" : "start"].frame : undefined}
          onFrame={(frame) => f.put({ frame })}
        />
      )}
      <div
        data-sheet-scroll
        className="flex max-h-[55%] shrink-0 flex-col gap-2.5 overflow-y-auto overscroll-contain border-t border-line bg-panel px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        {video?.both_frames && (
          <Segmented value={pair ? "pair" : "one"} options={WHAT} onChange={(v) => setPair(v === "pair")} />
        )}
        {pair && <Segmented value={which} options={WHICH} onChange={setWhich} title="The frame in hand" />}
        <Segmented value={f.shape} options={SHAPES} onChange={f.pickShape} title="Shape" />
        {!aims && (
          <Checkbox
            on={f.past}
            onChange={f.goPast}
            label={<span className="text-[13px]">Past the edges: the rest is drawn</span>}
          />
        )}
        {aims && (
          <Labeled label="What the camera ends on">
            <Input value={there} onChange={(e) => setThere(e.target.value)} placeholder="her hands" />
          </Labeled>
        )}
        <Labeled label={pair && at === "end" ? "What has happened by then" : "Different, if anything"}>
          <LineArea
            value={different}
            onText={(t) => f.put({ different: t })}
            placeholder="she has turned to the window"
          />
        </Labeled>
        {pair && at === "end" && (
          <Checkbox
            on={land}
            onChange={setLand}
            label={<span className="text-[13px]">Land exactly on this picture</span>}
          />
        )}
        {different.trim() && !aims && (
          <SliderRow
            label="Strength"
            min={0.2}
            max={0.8}
            step={0.05}
            value={take.strength}
            onValue={(strength) => f.put({ strength })}
          />
        )}
        {words && (
          <Labeled label="The picture shows">
            <Textarea
              value={said}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="who is there, where, in what light"
              className="max-h-32"
            />
          </Labeled>
        )}
        <Note tone={blocked ? "warn" : undefined}>{blocked ?? `${facts}${more}`}</Note>
        <div className="flex justify-end gap-2">
          {!pair && work.sharpen && !past && !work.change && (
            <Button
              disabled={!!blocked || busy}
              onClick={() => void go(true)}
              title="Without the GPU: these pixels, not sharpened"
            >
              Only cut
            </Button>
          )}
          <Button variant="primary" disabled={!!blocked || busy} onClick={() => void go()} className="w-32">
            {pair ? "Set up clip" : one}
          </Button>
        </div>
      </div>
    </>
  );
}

/** Open for the image in reframeAtom. */
export function ReframeLayer() {
  const [asked, setAsked] = useAtom(reframeAtom);
  const { video } = useCatalog().catalog;
  const id = asked?.id;
  const render = useAtomValue(rendersAtom)?.find((r) => r.id === id);
  const there = !!render;
  const from = useMemo(() => (there && id ? { render: id } : null), [there, id]);
  const close = () => setAsked(null);
  return (
    <FrameLayer from={from} title="Reframe" label="Reframe this image" onClose={close}>
      {(opened, key) =>
        render && (
          <Body
            key={key}
            render={render}
            opened={opened}
            pair={!!asked?.pair && !!video?.both_frames}
            onClose={close}
          />
        )
      }
    </FrameLayer>
  );
}
