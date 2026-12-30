// The frames set on one picture: one, or a clip's start and end in one shape, and what is different in each.
import { useState } from "react";

import { centered, reshaped, resized, type Frame } from "@/domain/library/frame";
import type { Pair } from "@/domain/library/pair";
import { cutOf, roomOf } from "@/domain/library/reframe";

export const SHAPES = [
  { value: "own", label: "As it is" },
  { value: "1:1", label: "1:1", ratio: 1 },
  { value: "4:5", label: "4:5", ratio: 4 / 5 },
  { value: "9:16", label: "9:16", ratio: 9 / 16 },
  { value: "16:9", label: "16:9", ratio: 16 / 9 },
] as const;
type Shape = (typeof SHAPES)[number]["value"];
type Take = { frame: Frame; different: string; strength: number };
const MIDDLE = { x: 0.5, y: 0.5 };

/** `at`: the frame in hand; one alone is the start. The end begins closer, so that there is a way to go. */
export function useFraming({ width, height }: { width: number; height: number }, at: keyof Pair<Take>) {
  const size = { width, height };
  const [shape, setShape] = useState<Shape>("own");
  const [past, setPast] = useState(false);
  const [takes, setTakes] = useState<Pair<Take>>(() => {
    const frame = centered(size, width / height);
    const plain = { different: "", strength: 0.5 };
    return { start: { ...plain, frame }, end: { ...plain, frame: resized(frame, 0.6, MIDDLE, size) } };
  });
  const [touched, setTouched] = useState(false); // the end by hand: until then it says nothing
  const room = roomOf(size, past);
  const both = (change: (f: Frame) => Frame) =>
    setTakes(({ start, end }) => ({
      start: { ...start, frame: change(start.frame) },
      end: { ...end, frame: change(end.frame) },
    }));
  return {
    shape,
    past,
    touched,
    room,
    takes,
    cuts: { start: cutOf(takes.start.frame, room, size), end: cutOf(takes.end.frame, room, size) },
    put: (to: Partial<Take>) => {
      if (at === "end" && to.frame) setTouched(true);
      setTakes((t) => ({ ...t, [at]: { ...t[at], ...to } }));
    },
    pickShape: (to: Shape) => {
      const picked = SHAPES.find((s) => s.value === to);
      setShape(to);
      both((f) => reshaped(f, picked && "ratio" in picked ? picked.ratio : width / height, room));
    },
    /** Past the edges the frame in hand opens a little, so that there is something to draw; back inside each is what still fits. */
    goPast: (on: boolean) => {
      const next = roomOf(size, on);
      const held = takes[at].frame;
      setPast(on);
      both((f) =>
        resized(
          { ...f, x: f.x - room.x + next.x, y: f.y - room.y + next.y },
          on && f === held ? 1.4 : 1,
          MIDDLE,
          next,
        ),
      );
    },
  };
}
