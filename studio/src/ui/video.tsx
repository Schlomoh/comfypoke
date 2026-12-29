// A clip on screen, and its buttons; how it plays is in use-player.ts. The picture under it is its first frame, so
// nothing moves when it starts.
import { useEffect, useState } from "react";

import { clock } from "@/domain/format";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { Slider } from "@/ui/slider";
import { seek, type Player } from "@/ui/use-player";

export function Video({ src, player, className }: { src: string; player: Player; className?: string }) {
  return (
    // a clip has no words to caption, and the prompt describes it
    // oxlint-disable-next-line jsx-a11y/media-has-caption
    <video
      key={src}
      ref={player.setEl}
      src={src}
      muted={player.muted}
      loop
      playsInline
      disableRemotePlayback
      className={cn("size-full", className)}
    />
  );
}

/** Where the clip is, to drag. */
function Scrubber({ el }: { el: HTMLVideoElement }) {
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);
  useEffect(() => {
    const read = () => {
      setAt(el.currentTime);
      setLength(Number.isFinite(el.duration) ? el.duration : 0);
    };
    read();
    el.addEventListener("timeupdate", read);
    el.addEventListener("loadedmetadata", read);
    return () => {
      el.removeEventListener("timeupdate", read);
      el.removeEventListener("loadedmetadata", read);
    };
  }, [el]);
  return (
    <>
      <Slider
        aria-label="Position in the clip"
        min={0}
        max={length || 1}
        step={0.04}
        value={at}
        onValue={(t) => {
          seek(el, t);
          setAt(t);
        }}
      />
      <span className="font-mono text-xs text-muted tabular-nums">{clock(at)}</span>
    </>
  );
}

/** Play or pause, sound, and with `scrub` the position. */
export function PlayerBar({
  player,
  scrub,
  className,
}: {
  player: Player;
  scrub?: boolean;
  className?: string;
}) {
  const { el, playing, setPlaying, muted, setMuted } = player;
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Button
        data-play
        onClick={() => setPlaying(!playing)}
        aria-label={playing ? "Pause" : "Play"}
        title={playing ? "Pause (P)" : "Play (P)"}
        className="w-11"
      >
        {playing ? "❚❚" : "▶"}
      </Button>
      <Button onClick={() => setMuted(!muted)} aria-pressed={!muted} className={muted ? "text-muted" : ""}>
        {muted ? "Sound off" : "Sound on"}
      </Button>
      {scrub && el && <Scrubber el={el} />}
    </div>
  );
}
