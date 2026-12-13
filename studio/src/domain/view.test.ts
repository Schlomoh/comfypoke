import { describe, expect, it } from "vitest";

import { FIT, rebased, scaleFor } from "@/domain/view";

describe("a zoom across images of different sizes", () => {
  const onOriginal = { scale: 2, cx: 0.3, cy: 0.6, of: 1024 };

  it("draws an upscale as wide as the image it was zoomed on", () => {
    expect(scaleFor(onOriginal, 2048)).toBe(1); // twice the pixels at half the scale: the same width on screen
    expect(2048 * (scaleFor(onOriginal, 2048) ?? 0)).toBe(1024 * 2);
    expect(scaleFor(onOriginal, 1024)).toBe(2);
  });

  it("reads a scale that names no image as the shown image's pixels, and fit as fit", () => {
    expect(scaleFor({ ...FIT, scale: 1 }, 2048)).toBe(1);
    expect(scaleFor(FIT, 2048)).toBeNull();
  });

  it("re-bases on a new image, keeping the spot and the width on screen", () => {
    expect(rebased(onOriginal, 2048, true)).toEqual({ scale: 1, cx: 0.3, cy: 0.6, of: 2048 });
  });

  it("stamps a scale with the image shown, and leaves the view alone otherwise", () => {
    expect(rebased({ ...FIT, scale: 1 }, 2048, false)).toEqual({ ...FIT, scale: 1, of: 2048 });
    expect(rebased(onOriginal, 2048, false)).toBe(onOriginal); // not its own image's change: another view's width
    expect(rebased(FIT, 2048, true)).toBe(FIT);
  });
});
