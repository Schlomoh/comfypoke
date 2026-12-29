// A clip's start and end framed on one picture (features/frame/reframe.tsx): what the two frames say of how the camera moves, and
// why they cannot be made.
import type { Frame } from "@/domain/library/frame";
import { cutBlocked, isWhole, type Ask, type Cut } from "@/domain/library/reframe";
import type { Move } from "@/domain/recipe/camera-move";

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

/** Why the two cannot be made, or null. The whole picture is fine for one of them: it is used as it is. */
export function pairBlocked({ start, end }: Pair<Take>, size: Size) {
  const [a, b] = [start, end].map((t) => cutBlocked(t, size, t));
  if (a) return `Start: ${a}`;
  if (b) return `End: ${b}`;
  return same(start, end) ? "start and end are the same: move one, or say what is different" : null;
}

/** Whether a frame is the picture itself, with nothing to make. */
export const asIs = (t: Take, size: Size) => isWhole(t, size) && !t.different.trim();
