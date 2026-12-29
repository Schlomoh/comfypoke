// A frame over a picture, in the picture's pixels: moved and sized by hand (features/frame), and cut out of it.
type Size = { width: number; height: number };
export type Frame = { x: number; y: number; w: number; h: number };

const SMALLEST = 64;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** The frame pushed back into the picture, its size kept. */
const inside = (f: Frame, { width, height }: Size): Frame => ({
  ...f,
  x: clamp(f.x, 0, width - f.w),
  y: clamp(f.y, 0, height - f.h),
});

/** The largest frame of a shape (width by height), in the middle. */
export function centered({ width, height }: Size, ratio: number): Frame {
  const w = Math.min(width, height * ratio);
  const h = w / ratio;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

export const moved = (f: Frame, dx: number, dy: number, size: Size) =>
  inside({ ...f, x: f.x + dx, y: f.y + dy }, size);

/** How long a side can get while the point `at` of it is held still at a corner; the picture's whole side from the middle. */
function room(at: number, start: number, length: number, whole: number) {
  if (at === 0) return whole - start;
  return at === 1 ? start + length : whole;
}

/** The frame `by` times as large, its shape kept and the point `at` (fractions of it) held still: the middle for a pinch, the
 * opposite corner for a corner. Never under SMALLEST pixels wide, nor larger than the picture. */
export function resized(f: Frame, by: number, at: { x: number; y: number }, size: Size): Frame {
  const high = room(at.y, f.y, f.h, size.height);
  const most = Math.min(room(at.x, f.x, f.w, size.width), (high * f.w) / f.h);
  const w = clamp(f.w * by, Math.min(SMALLEST, most), most);
  const h = (w * f.h) / f.w;
  return inside({ x: f.x + (f.w - w) * at.x, y: f.y + (f.h - h) * at.y, w, h }, size);
}

/** The frame in another shape (width by height), about its middle and as large as before where there is room. */
export function reshaped(f: Frame, ratio: number, size: Size): Frame {
  const w = Math.min(Math.sqrt(f.w * f.h * ratio), size.width, size.height * ratio);
  const h = w / ratio;
  return inside({ x: f.x + (f.w - w) / 2, y: f.y + (f.h - h) / 2, w, h }, size);
}

/** A square around a face as the face finder gives it (its box, a little grown): with room for the hair, chin and neck, which
 * the head swap takes, and without which the finder does not know it for a face again. */
export function aroundFace([x0, y0, x1, y1]: readonly [number, number, number, number], size: Size): Frame {
  const side = Math.min(1.8 * Math.max(x1 - x0, y1 - y0), size.width, size.height);
  return inside({ x: (x0 + x1 - side) / 2, y: (y0 + y1 - side) / 2, w: side, h: side }, size);
}
