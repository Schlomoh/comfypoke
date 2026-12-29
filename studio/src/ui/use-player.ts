// How a clip plays: muted, in a loop, by itself unless the device asks for less motion or refuses to autoplay (Low
// Power Mode); then it waits for its button.
import { useEffect, useState } from "react";

export type Player = ReturnType<typeof usePlayer>;

/** `held`: not to be seen or heard now, whatever its buttons say (hidden images, something over it). `silent`: seen
 * without its buttons, so never heard: there would be nothing to stop it with. */
export function usePlayer(held: boolean, silent = false) {
  const [el, setEl] = useState<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [off, setMuted] = useState(true);
  const muted = off || held || silent;
  useEffect(() => {
    if (!el) return;
    if (held || !playing) return el.pause();
    el.play().catch((e: unknown) => {
      // an AbortError is this clip making way for the next one
      if (!(e instanceof DOMException && e.name === "NotAllowedError")) return;
      if (muted) setPlaying(false);
      else setMuted(true); // iOS plays sound only right after a tap: the next clip goes on without it
    });
  }, [el, held, playing, muted]);
  return { el, setEl, playing, setPlaying, muted, setMuted };
}

export const seek = (el: HTMLVideoElement, t: number) => {
  el.currentTime = t;
};
