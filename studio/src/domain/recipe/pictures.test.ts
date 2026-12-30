import { describe, expect, it } from "vitest";

import { parseRecipe } from "@/domain/parse";
import { howInstead, picturesIn, picturesOf } from "@/domain/recipe/pictures";
import { EMPTY, newPerson, phrase, type Recipe } from "@/domain/recipe/recipe";
import { imageReused } from "@/domain/recipe/restore";

const mia = { ...newPerson("Mia"), id: "a", face: "photo", who: [phrase("tall")] };
const tom = { ...newPerson("Tom"), id: "b", who: [phrase("old")] };
const one: Recipe = { ...EMPTY, cast: [mia], place: "shop" };
const krea = { pictures: ["krea2"] };
const by = { family: "krea2", last: "krea2", swaps: ["krea2"] };

describe("what a render takes from pictures", () => {
  const free = { ...one, place: null };
  const others = { ...free, scene: { ...free.scene, others: [phrase("two friends")] } };
  const two = { ...free, cast: [mia, tom] };
  it("is the person drawn from their photo, or with it swapped on", () => {
    expect(picturesOf(free, krea, by)).toEqual({ drawn: mia });
    expect(picturesOf({ ...free, likeness: "swap" }, krea, by)).toEqual({ swapped: mia });
    expect(howInstead(free)).toBeNull();
  });
  it("swaps the photo on where nothing tells whose it is while the picture is drawn", () => {
    for (const r of [two, others]) {
      expect(picturesOf(r, krea, by)).toEqual({ swapped: mia });
      expect(howInstead(r)).toContain("swapped on");
    }
  });
  it("never swaps a face in a picture, where it could land on somebody there", () => {
    const swap = { ...one, likeness: "swap" as const };
    expect(picturesOf(swap, krea, by)).toEqual({ place: "shop", drawn: mia });
    expect(howInstead(swap)).toContain("drawn in");
    for (const r of [two, others]) {
      const shown = picturesOf({ ...r, place: "shop" }, krea, by);
      expect(shown.swapped).toBeUndefined();
      expect(shown.blocked).toContain("one person at a time");
    }
    expect(picturesOf({ ...one, cast: [tom, { ...tom, id: "c" }] }, krea, by)).toEqual({ place: "shop" });
  });
  it("is counted in recipes as they were stored, whatever they hold", () => {
    const blocks = { blocks: { subject: { text: "a cat", on: true } }, model: "turbo" };
    const { likeness: _, place: __, together: ___, ...early } = one;
    expect([blocks, early, {}].map(picturesIn)).toEqual([0, 0, 0]);
  });
  it("is counted, as each picture makes a render slower", () => {
    const n = [one, free, { ...one, cast: [tom] }, { ...free, likeness: "swap" as const }, two].map(
      picturesIn,
    );
    expect(n).toEqual([2, 1, 1, 0, 0]);
  });
  it("goes by the model that draws, and the swap by the last one", () => {
    const zimage = { ...by, family: "zimage" };
    expect(picturesOf(one, krea, zimage)).toEqual({ swapped: mia });
    expect(picturesOf(one, krea, { ...zimage, last: "zimage" })).toEqual({});
    expect(picturesOf(one, krea, { ...by, last: "zimage" })).toEqual({ place: "shop", drawn: mia });
  });
  it("is as before on a deploy that draws from none", () => {
    expect(picturesOf(one, {}, by)).toEqual({ swapped: mia });
  });
});

describe("a stored recipe", () => {
  it("keeps the place and how the photo gets in, and brings them back with Reuse", () => {
    const back = parseRecipe(JSON.parse(JSON.stringify(one)));
    expect([back.place, back.likeness]).toEqual(["shop", "drawn"]);
    expect(imageReused(EMPTY, back)).toMatchObject({ place: "shop", likeness: "drawn" });
    expect(parseRecipe({ ...one, likeness: "swap" }).likeness).toBe("swap");
  });
  it("from before the choice still has its photo swapped on, and an empty one starts with the new way", () => {
    const { likeness: _, place: __, ...old } = one;
    expect(parseRecipe(old)).toMatchObject({ likeness: "swap", place: null });
    expect(parseRecipe({}).likeness).toBe("drawn");
  });
});
