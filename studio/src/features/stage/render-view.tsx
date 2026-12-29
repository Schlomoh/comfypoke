// A finished render to look at, zoomed and swiped (zoom-view.tsx). A clip plays over its first frame, inside the zoomed
// box, so a tap and a swipe do what they do on an image; its buttons sit over the corner, or under it with the scrubber.
import { useAtomValue } from "jotai";
import type { ComponentProps } from "react";

import { useClipUrl } from "@/data/db/renders";
import type { Render } from "@/domain/library/render";
import { ZoomView } from "@/features/stage/zoom-view";
import { veilAtom } from "@/state/studio";
import { cn } from "@/ui/cn";
import { usePlayer } from "@/ui/use-player";
import { PlayerBar, Video } from "@/ui/video";

type Zoom = Omit<ComponentProps<typeof ZoomView>, "alt" | "overlay" | "paint">;

/** `bar`: the clip's buttons' class, over the corner; `scrub` puts them under the clip, with the scrubber. */
export function RenderView({
  render,
  held = false,
  scrub,
  bar,
  ...zoom
}: Zoom & { render: Render; held?: boolean; scrub?: boolean; bar?: string }) {
  const clip = useClipUrl(render);
  const player = usePlayer(useAtomValue(veilAtom) || held);
  return (
    // the same tree for an image: stepping from one to the other keeps the picture mounted
    <div className="relative flex size-full flex-col">
      <div className="min-h-0 flex-1">
        <ZoomView {...zoom} alt={render.prompt} overlay={clip && <Video src={clip} player={player} />} />
      </div>
      {clip && (
        <PlayerBar
          player={player}
          scrub={scrub}
          className={cn(scrub ? "shrink-0 px-3 py-2" : "absolute bottom-1 left-1 z-10", bar)}
        />
      )}
    </div>
  );
}

/** A clip playing over its picture with no buttons of its own: the compare view, where a tap marks the best. */
export function ClipOver({ render }: { render: Render }) {
  const clip = useClipUrl(render);
  const player = usePlayer(useAtomValue(veilAtom));
  return clip ? <Video src={clip} player={player} className="absolute inset-0 object-contain" /> : null;
}
