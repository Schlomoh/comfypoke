// Reframe: a picture framed anew, closer or past its edges, and what is different in it.
import { useAtom, useAtomValue } from "jotai";
import { useEffect, useMemo, useRef, useState } from "react";

import { useObjectUrl } from "@/data/db/renders";
import { useGpu } from "@/data/queries";
import { centered, reshaped, resized, type Frame } from "@/domain/library/frame";
import { lineage } from "@/domain/library/lineage";
import { cutOf, framed, pictureSaid, reframeBlocked, roomOf, workOn } from "@/domain/library/reframe";
import type { Render } from "@/domain/library/render";
import { FrameLayer, type Opened } from "@/features/frame/frame-layer";
import { FrameView } from "@/features/frame/frame-view";
import { useReframe } from "@/state/reframe";
import { reframeAtom, rendersAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Labeled, LineArea, Textarea } from "@/ui/field";
import { Segmented } from "@/ui/segmented";
import { SliderRow } from "@/ui/slider";
import { Note } from "@/ui/text";

const SHAPES = [
  { value: "own", label: "As it is" },
  { value: "1:1", label: "1:1", ratio: 1 },
  { value: "4:5", label: "4:5", ratio: 4 / 5 },
  { value: "9:16", label: "9:16", ratio: 9 / 16 },
  { value: "16:9", label: "16:9", ratio: 16 / 9 },
] as const;
type Shape = (typeof SHAPES)[number]["value"];
const MIDDLE = { x: 0.5, y: 0.5 };

/** The frame, set by hand, in a room that ends at the picture's edges or goes past them. */
function useFrame({ width, height }: Opened["size"]) {
  const size = { width, height };
  const [shape, setShape] = useState<Shape>("own");
  const [past, setPast] = useState(false);
  const [frame, setFrame] = useState<Frame>(() => centered(size, width / height));
  const room = roomOf(size, past);
  return {
    shape,
    past,
    frame,
    room,
    setFrame,
    cut: cutOf(frame, room, size),
    pickShape: (to: Shape) => {
      const picked = SHAPES.find((s) => s.value === to);
      setShape(to);
      setFrame(reshaped(frame, picked && "ratio" in picked ? picked.ratio : width / height, room));
    },
    /** Past the edges it opens a little, so that there is something to draw; back inside it is what still fits. */
    goPast: (on: boolean) => {
      const next = roomOf(size, on);
      const there = { ...frame, x: frame.x - room.x + next.x, y: frame.y - room.y + next.y };
      setPast(on);
      setFrame(resized(there, on ? 1.4 : 1, MIDDLE, next));
    },
  };
}

function Body({ render, opened, onClose }: { render: Render; opened: Opened; onClose: () => void }) {
  const url = useObjectUrl(opened.photo);
  const all = useAtomValue(rendersAtom);
  const { gpu } = useGpu();
  const { make } = useReframe();
  const f = useFrame(opened.size);
  const [different, setDifferent] = useState("");
  const [strength, setStrength] = useState(0.5);
  const known = useMemo(() => pictureSaid(lineage(all ?? [], render.id).chain), [all, render.id]);
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const said = typed ?? known;

  const { box, past } = f.cut;
  const work = workOn(f.cut, { said, different });
  const blocked = reframeBlocked(f.cut, opened.size, { said, different });
  const out = work.any ? framed(box) : { width: box.w, height: box.h };
  const cost = gpu ? ` · $${((work.seconds * gpu.rate_per_hour) / 3600).toFixed(3)}` : "";
  const closed = useRef(new AbortController());
  useEffect(() => {
    const c = new AbortController();
    closed.current = c;
    return () => c.abort();
  }, []);
  const go = async (cutOnly = false) => {
    const { signal } = closed.current;
    setBusy(true);
    const done = await make(
      render,
      opened.photo,
      { box, past, said, different, strength },
      { signal, cutOnly },
    );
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
          place={{ ...f.room, ...opened.size }}
          frame={f.frame}
          onFrame={f.setFrame}
        />
      )}
      <div
        data-sheet-scroll
        className="flex max-h-[55%] shrink-0 flex-col gap-2.5 overflow-y-auto overscroll-contain border-t border-line bg-panel px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        <Segmented value={f.shape} options={SHAPES} onChange={f.pickShape} title="Shape" />
        <Checkbox
          on={f.past}
          onChange={f.goPast}
          label={<span className="text-[13px]">Past the edges: the rest is drawn</span>}
        />
        <Labeled label="Different, if anything">
          <LineArea value={different} onText={setDifferent} placeholder="she has turned to the window" />
        </Labeled>
        {work.change && (
          <SliderRow
            label="Strength"
            min={0.2}
            max={0.8}
            step={0.05}
            value={strength}
            onValue={setStrength}
          />
        )}
        {(work.change || past) && (
          <Labeled label="The picture shows">
            <Textarea
              value={said}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="who is there, where, in what light"
              className="max-h-32"
            />
          </Labeled>
        )}
        <Note tone={blocked ? "warn" : undefined}>
          {blocked ??
            `${box.w}×${box.h} → ${out.width}×${out.height}${work.any ? ` · about ${work.seconds} s${cost}` : ", as it is"}${work.change ? ". A change redraws faces too: less strength keeps them." : ""}`}
        </Note>
        <div className="flex justify-end gap-2">
          {work.sharpen && !past && !work.change && (
            <Button
              disabled={!!blocked || busy}
              onClick={() => void go(true)}
              title="Without the GPU: these pixels, not sharpened"
            >
              Only cut
            </Button>
          )}
          <Button variant="primary" disabled={!!blocked || busy} onClick={() => void go()} className="w-32">
            {work.any ? "Reframe" : "Cut it out"}
          </Button>
        </div>
      </div>
    </>
  );
}

/** Open for the image in reframeAtom. */
export function ReframeLayer() {
  const [id, setId] = useAtom(reframeAtom);
  const render = useAtomValue(rendersAtom)?.find((r) => r.id === id);
  const there = !!render;
  const from = useMemo(() => (there && id ? { render: id } : null), [there, id]);
  const close = () => setId(null);
  return (
    <FrameLayer from={from} title="Reframe" label="Reframe this image" onClose={close}>
      {(opened, key) => render && <Body key={key} render={render} opened={opened} onClose={close} />}
    </FrameLayer>
  );
}
