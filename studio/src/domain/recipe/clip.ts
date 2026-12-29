// A clip before it is made: the size it gets, how long it takes, how many go out at once.
import { ASPECTS } from "@/domain/recipe/recipe";

type Size = { width: number; height: number };

/** One Generate sends at most this many: each is a minute or more of GPU. */
export const MAX_CLIPS = 4;

const AREA = 768 * 1344;
const side = (v: number) => Math.max(32, Math.round(v / 32) * 32);
/** The size H3 draws a shape at, as graphs.canvas on the server. */
export function canvas({ width, height }: Size): Size {
  const s = Math.min(768 / Math.min(width, height), Math.sqrt(AREA / (width * height)));
  return { width: side(width * s), height: side(height * s) };
}
export function clipShape(aspect: string) {
  const { w, h } = ASPECTS.find((a) => a.label === aspect) ?? ASPECTS[0];
  return canvas({ width: w * 100, height: h * 100 });
}

/** Seconds a clip should take before this device has made one like it. Measured on the L40S: 63 s for 5 s at 768×768 in
 * Fast, 133 at 1024×1024 (so time grows with size to the power 1.3), and Best 2.6 times Fast. */
export const firstGuess = (seconds: number, quality: string, { width, height }: Size) =>
  63 * ((seconds / 5) * ((width * height) / 768 ** 2)) ** 1.3 * (quality === "best" ? 2.6 : 1);
