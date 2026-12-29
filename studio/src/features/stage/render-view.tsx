// A finished render to look at, zoomed and swiped (zoom-view.tsx). A clip plays over its first frame, inside the zoomed
// box, so a tap and a swipe do what they do on an image; its buttons sit over the corner, or under it with the scrubber.
import { useAtomValue } from "jotai";
import type { ComponentProps } from "react";

import { useObjectUrl, useVideo } from "@/data/db/renders";
import type { Render } from "@/domain/library/render";
import { ZoomView } from "@/features/stage/zoom-view";
import { veilAtom } from "@/state/studio";
import { usePlayer } from "@/ui/use-player";
import { PlayerBar, Video } from "@/ui/video";

type Zoom = Omit<ComponentProps<typeof ZoomView>, "alt" | "overlay" | "paint">;

export function RenderView({
  render,
  held = false,
  scrub,
  ...zoom
}: Zoom & { render: Render; held?: boolean; scrub?: boolean }) {
  const clip = useObjectUrl(useVideo(render));
  const player = usePlayer(useAtomValue(veilAtom) || held);
  const picture = (
    <ZoomView {...zoom} alt={render.prompt} overlay={clip && <Video src={clip} player={player} />} />
  );
  if (!render.video) return picture;
  return (
    <div className="relative flex size-full flex-col">
      <div className="min-h-0 flex-1">{picture}</div>
      {clip && (
        <PlayerBar
          player={player}
          scrub={scrub}
          className={scrub ? "shrink-0 px-3 py-2" : "absolute bottom-1 left-1 z-10"}
        />
      )}
    </div>
  );
}

/** A clip playing over its picture with no buttons of its own: the compare view, where a tap marks the best. */
export function ClipOver({ render }: { render: Render }) {
  const clip = useObjectUrl(useVideo(render));
  const player = usePlayer(useAtomValue(veilAtom));
  return clip ? <Video src={clip} player={player} className="absolute inset-0 object-contain" /> : null;
}
