import { describe, expect, it } from "vitest";

import { parseRecipe } from "@/domain/parse";
import { picturesOf } from "@/domain/recipe/pictures";
import { EMPTY, newPerson, phrase, type Recipe } from "@/domain/recipe/recipe";
import { imageReused } from "@/domain/recipe/restore";

const mia = { ...newPerson("Mia"), id: "a", face: "photo", who: [phrase("tall")] };
const tom = { ...newPerson("Tom"), id: "b", who: [phrase("old")] };
const one: Recipe = { ...EMPTY, cast: [mia], place: "shop" };
const krea = { pictures: ["krea2"] };
const by = { family: "krea2", last: "krea2", swaps: ["krea2"] };

describe("what a render takes from pictures", () => {
  it("is the place, and the person drawn from their photo or with it swapped on", () => {
    expect(picturesOf(one, krea, by)).toEqual({ place: "shop", drawn: mia });
    expect(picturesOf({ ...one, likeness: "swap" }, krea, by)).toEqual({ place: "shop", swapped: mia });
    expect(picturesOf({ ...one, cast: [tom] }, krea, by)).toEqual({ place: "shop" });
  });
  it("swaps the photo on where nothing tells whose it is while the picture is drawn", () => {
    const others = { ...one, scene: { ...one.scene, others: [phrase("two friends")] } };
    for (const r of [{ ...one, cast: [mia, tom] }, others])
      expect(picturesOf(r, krea, by)).toEqual({ place: "shop", swapped: mia });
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
