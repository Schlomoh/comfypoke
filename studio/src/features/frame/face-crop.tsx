// Cutting a face out of a picture, for a face photo: a square to set by hand, or around a face the app knows or is asked to
// find. Only what is in it is kept (data/db/faces.ts); looking for faces sends the whole picture, sealed, as every look does.
import { useStore } from "jotai";
import { useEffect, useRef, useState } from "react";

import { api, Locked } from "@/data/api";
import { cutFace, shrink } from "@/data/db/faces";
import { useObjectUrl } from "@/data/db/renders";
import { useSpace, type Space } from "@/data/db/space";
import { imageRef, withImages } from "@/data/images";
import { lockApp, useGpu } from "@/data/queries";
import { errorText } from "@/domain/format";
import { aroundFace, centered, type Frame } from "@/domain/library/frame";
import { facesOf, type Found } from "@/domain/people/people";
import { pixelsOf } from "@/features/edit/mask";
import { peopleAtom } from "@/features/edit/people/state";
import { FrameLayer, type Opened, type Source } from "@/features/frame/frame-layer";
import { FrameView } from "@/features/frame/frame-view";
import { preview } from "@/state/preview";
import { Button } from "@/ui/button";
import { notify } from "@/ui/notify";
import { Note } from "@/ui/text";

export type { Source as FaceSource } from "@/features/frame/frame-layer";
type Box = Found["box"];

const SMALL = 256; // pixels of a crop below which there is little to go by
const LOOK_SIDE = 1600; // the finder works at 640; more only takes longer to send

/** The faces on a photo, found on the GPU, in the photo's pixels. */
async function find(space: Space, { photo, size }: Opened): Promise<Box[]> {
  const by = Math.min(1, LOOK_SIDE / Math.max(size.width, size.height));
  const sent = { width: Math.round(size.width * by), height: Math.round(size.height * by) };
  const jpeg = await shrink(photo, LOOK_SIDE);
  const found = await preview(space, () =>
    withImages(space, async (t) => api.faces(t.wire, await imageRef(t, jpeg, sent), [])),
  );
  const { px, width } = await pixelsOf(found);
  const back = size.width / width;
  return facesOf(px, width).map(({ box: [a, b, c, d] }) => [a * back, b * back, c * back, d * back]);
}

function Body({ from, opened, onCut, onClose }: Props & { from: Source; opened: Opened }) {
  const space = useSpace();
  const store = useStore();
  const { gpu } = useGpu();
  const { photo, size } = opened;
  const url = useObjectUrl(photo);
  // People has looked at this image: its faces are known
  const [faces, setFaces] = useState<Box[] | null>(() => {
    const rows = "render" in from ? store.get(peopleAtom)[from.render] : undefined;
    const known = rows?.flatMap((r) => (r.found ? [r.found.box] : []));
    return known?.length ? known : null;
  });
  const [frame, setFrame] = useState<Frame>(() => (faces ? aroundFace(faces[0], size) : centered(size, 1)));
  const [cutting, setCutting] = useState(false);
  const [looking, setLooking] = useState(false);
  const touched = useRef(false); // set by hand since the look for faces started
  const live = useRef(true); // closed meanwhile, nothing more happens
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const byHand = (f: Frame) => {
    touched.current = true;
    setFrame(f);
  };
  const awake = !!gpu?.booted && (gpu.state === "warm" || gpu.state === "busy");

  const look = async () => {
    setLooking(true);
    touched.current = false;
    try {
      const found = await find(space, opened);
      if (!live.current) return;
      if (!found.length) return notify("No face found: set the frame by hand.");
      setFaces(found);
      if (!touched.current) setFrame(aroundFace(found[0], size));
    } catch (e) {
      if (e instanceof Locked) lockApp();
      else if (live.current) notify(`Could not look for faces: ${errorText(e)}`, { bad: true });
    } finally {
      setLooking(false);
    }
  };
  const use = async () => {
    setCutting(true);
    try {
      const cut = await cutFace(photo, frame);
      if (!live.current) return;
      onClose();
      await onCut(cut);
    } catch (e) {
      notify(`Could not cut it out: ${errorText(e)}`, { bad: true });
      setCutting(false);
    }
  };
  return (
    <>
      {url && <FrameView src={url} size={size} frame={frame} onFrame={byHand} />}
      <div className="flex shrink-0 flex-col gap-2.5 border-t border-line bg-panel px-4 py-3">
        {frame.w < SMALL ? (
          <Note tone="warn" className="min-h-8">
            Only {Math.round(frame.w)} pixels wide: little to know a face by.
          </Note>
        ) : (
          <Note className="min-h-8">
            Leave room for hair, chin and neck. Only the frame is kept.{" "}
            {!faces && awake && "Finding the face sends the whole picture once, encrypted."}
          </Note>
        )}
        <div className="flex flex-wrap gap-2">
          {faces && faces.length > 1
            ? faces.map((f, i) => (
                <Button key={f.join()} onClick={() => setFrame(aroundFace(f, size))}>
                  Face {i + 1}
                </Button>
              ))
            : !faces &&
              awake && (
                <Button
                  disabled={looking}
                  onClick={() => void look()}
                  title="Sends the whole picture to the GPU, encrypted, to look at once"
                >
                  {looking ? "Looking…" : "Find the face"}
                </Button>
              )}
          <Button variant="primary" disabled={cutting} onClick={() => void use()} className="ml-auto w-32">
            Use this
          </Button>
        </div>
      </div>
    </>
  );
}

type Props = { onCut: (cut: Blob) => Promise<void>; onClose: () => void };

/** Open while there is something to cut from. */
export function FaceCrop({ from, ...props }: Props & { from: Source | null }) {
  return (
    <FrameLayer from={from} title="The face" label="The face in this photo" onClose={props.onClose}>
      {(opened, key) => from && <Body key={key} from={from} opened={opened} {...props} />}
    </FrameLayer>
  );
}
