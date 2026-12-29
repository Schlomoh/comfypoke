import { describe, expect, it } from "vitest";

import { aroundFace, centered, moved, reshaped, resized } from "@/domain/library/frame";

const size = { width: 900, height: 1200 };
const middle = { x: 0.5, y: 0.5 };

describe("a frame over a picture", () => {
  it("starts as the largest of its shape, in the middle", () => {
    expect(centered(size, 1)).toEqual({ x: 0, y: 150, w: 900, h: 900 });
    expect(centered(size, 0.5)).toEqual({ x: 150, y: 0, w: 600, h: 1200 });
  });
  it("stops at every edge as it moves", () => {
    const f = { x: 100, y: 100, w: 300, h: 300 };
    expect(moved(f, 50, -20, size)).toMatchObject({ x: 150, y: 80 });
    expect(moved(f, -500, -500, size)).toMatchObject({ x: 0, y: 0, w: 300, h: 300 });
    expect(moved(f, 5000, 5000, size)).toMatchObject({ x: 600, y: 900, w: 300, h: 300 });
  });
  it("takes another shape about its middle, as large as before while there is room", () => {
    expect(reshaped({ x: 300, y: 300, w: 200, h: 200 }, 4, size)).toEqual({ x: 200, y: 350, w: 400, h: 100 });
    expect(reshaped({ x: 0, y: 0, w: 900, h: 1200 }, 1, size)).toEqual({ x: 0, y: 150, w: 900, h: 900 });
    expect(reshaped({ x: 700, y: 0, w: 200, h: 200 }, 4, size)).toMatchObject({ x: 500, w: 400 });
  });
  it("goes back into the picture when its room gets smaller", () => {
    const f = { x: -300, y: -100, w: 1200, h: 1600 };
    expect(resized(f, 1, middle, size)).toEqual({ x: 0, y: 0, w: 900, h: 1200 });
  });
  it("keeps its shape and the point held still as it is sized", () => {
    const f = { x: 200, y: 200, w: 200, h: 400 };
    expect(resized(f, 0.5, middle, size)).toEqual({ x: 250, y: 300, w: 100, h: 200 });
    // the lower right corner pulled: the upper left stays
    expect(resized(f, 1.5, { x: 0, y: 0 }, size)).toEqual({ x: 200, y: 200, w: 300, h: 600 });
  });
  it("stops a corner at the picture's edge, the one across from it still", () => {
    const f = { x: 500, y: 500, w: 300, h: 300 };
    expect(resized(f, 2, { x: 0, y: 0 }, size)).toEqual({ x: 500, y: 500, w: 400, h: 400 });
    expect(resized(f, 9, { x: 1, y: 1 }, size)).toEqual({ x: 0, y: 0, w: 800, h: 800 });
    expect(resized({ ...f, y: 850 }, 2, { x: 1, y: 0 }, size)).toEqual({ x: 450, y: 850, w: 350, h: 350 });
  });
  it("is never larger than the picture, nor too small to hold", () => {
    const f = { x: 200, y: 200, w: 200, h: 200 };
    expect(resized(f, 100, middle, size)).toEqual({ x: 0, y: 0, w: 900, h: 900 });
    expect(resized(f, 0.001, middle, size)).toMatchObject({ w: 64, h: 64 });
    expect(resized({ x: 0, y: 0, w: 40, h: 40 }, 0.1, middle, { width: 40, height: 50 })).toMatchObject({
      w: 40,
    });
  });
  it("leaves a face room, and stays in the picture where the face is at its edge", () => {
    expect(aroundFace([400, 400, 500, 500], size)).toEqual({ x: 360, y: 360, w: 180, h: 180 });
    expect(aroundFace([0, 0, 100, 100], size)).toEqual({ x: 0, y: 0, w: 180, h: 180 });
    expect(aroundFace([0, 100, 900, 1100], size)).toMatchObject({ x: 0, w: 900, h: 900 });
  });
});
