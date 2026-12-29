// How a clip plays: muted, in a loop, by itself unless the device asks for less motion or refuses to autoplay (Low
// Power Mode); then it waits for its button.
import { useEffect, useState } from "react";

export type Player = ReturnType<typeof usePlayer>;

/** `held`: not to be seen or heard now, whatever its buttons say (hidden images, something over it). */
export function usePlayer(held: boolean) {
  const [el, setEl] = useState<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(() => !matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [muted, setMuted] = useState(true);
  useEffect(() => {
    if (!el) return;
    if (held || !playing) return el.pause();
    el.play().catch((e: unknown) => {
      // an AbortError is this clip making way for the next one
      if (e instanceof DOMException && e.name === "NotAllowedError") setPlaying(false);
    });
  }, [el, held, playing]);
  return { el, setEl, playing, setPlaying, muted: muted || held, setMuted };
}

export const seek = (el: HTMLVideoElement, t: number) => {
  el.currentTime = t;
};
