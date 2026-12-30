// A clip's start framed on a picture, and where its camera ends (features/frame/reframe.tsx): what the two frames say of how the
// camera moves, and why they cannot be used. Only to land exactly on the second is it made into a picture too.
import type { Frame } from "@/domain/library/frame";
import { cutBlocked, isWhole, type Ask, type Cut } from "@/domain/library/reframe";
import { targetIn, type Move } from "@/domain/recipe/camera-move";

type Size = { width: number; height: number };
type Take = Cut & Ask;
export type Pair<T> = { start: T; end: T };
export type End = keyof Pair<unknown>;

function sizeOf(v: number, medium: number, large: number): Move["size"] {
  if (v < medium) return "small";
  return v < large ? "medium" : "large";
}

/** How the camera gets from one frame to the other: closer, farther, or across; null when it stays. */
export function moveBetween({ start: a, end: b }: Pair<Frame>): Move | null {
  const zoom = Math.sqrt((a.w * a.h) / (b.w * b.h));
  const by = Math.max(zoom, 1 / zoom);
  if (by > 1.12)
    return { verb: zoom > 1 ? "pushes in" : "pulls out", size: sizeOf(by, 1.4, 2.2), speed: "normal" };
  const dx = (b.x + b.w / 2 - a.x - a.w / 2) / a.w;
  const dy = (b.y + b.h / 2 - a.y - a.h / 2) / a.h;
  const far = Math.max(Math.abs(dx), Math.abs(dy));
  if (far < 0.05) return null;
  const [pan, tilt] = [dx > 0 ? "pans right" : "pans left", dy > 0 ? "tilts down" : "tilts up"];
  const verb = Math.abs(dx) >= Math.abs(dy) ? pan : tilt;
  return { verb, size: sizeOf(far, 0.3, 0.7), speed: "normal" };
}

const same = (a: Take, b: Take) =>
  (["x", "y", "w", "h"] as const).every((k) => a.box[k] === b.box[k]) &&
  a.different.trim() === b.different.trim();

/** How far the middle of a stretch is from the middle of another, by the length of that. */
const off = (at: number, size: number, from: number, all: number) => (at + size / 2 - from - all / 2) / all;
const word = (by: number, before: string, after: string) => {
  if (Math.abs(by) < 0.1) return "";
  return by < 0 ? before : after;
};
/** Where in the first frame the second one is, for a prompt; "" in its middle. */
function whereIn({ start: a, end: b }: Pair<Frame>) {
  const side = word(off(b.x, b.w, a.x, a.w), "left", "right");
  const height = word(off(b.y, b.h, a.y, a.h), "upper", "lower");
  if (side && height) return `${height} ${side}`;
  return side || (height && `${height} part`);
}

/** The camera's move from the start to where it ends, with what is there in the person's words, or else where that is. */
export function moveTo(frames: Pair<Frame>, there: string): Move | null {
  const move = moveBetween(frames);
  if (!move) return null;
  const where = whereIn(frames);
  const what = targetIn(there);
  if (move.verb === "pulls out") return move; // it goes away from what it showed
  if (what) return { ...move, toward: what };
  return move.verb === "pushes in" && where ? { ...move, toward: `the ${where} of the picture` } : move;
}

/** The camera's move to something in words alone, with no second frame set. */
export function moveToward(there: string): Move | null {
  const toward = targetIn(there);
  return toward ? { verb: "pushes in", size: "medium", speed: "normal", toward } : null;
}

/** Why the start cannot be made, or nothing was framed; null when it can be used. `move`: how the camera goes from there. */
export function framesBlocked({ start, end }: Pair<Take>, size: Size, move: Move | null) {
  const why = cutBlocked(start, size, start);
  if (why) return `Start: ${why}`;
  return move || end.different.trim() || !asIs(start, size)
    ? null
    : "frame the start, or where the camera ends";
}

/** Why the two cannot be made, or null. The whole picture is fine for one of them: it is used as it is. */
export function pairBlocked({ start, end }: Pair<Take>, size: Size) {
  const [a, b] = [start, end].map((t) => cutBlocked(t, size, t));
  if (a) return `Start: ${a}`;
  if (b) return `End: ${b}`;
  return same(start, end) ? "start and end are the same: move one, or say what is different" : null;
}

/** Whether a frame is the picture itself, with nothing to make. */
export const asIs = (t: Take, size: Size) => isWhole(t, size) && !t.different.trim();
