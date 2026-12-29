import { describe, expect, it } from "vitest";

import { applyFilter, inEffect, NO_FILTER } from "@/domain/library/library-filter";
import type { Render } from "@/domain/library/render";
import { unmarked } from "@/domain/looks/loras";
import { parseRecipe } from "@/domain/parse";
import { CLIP, phrasesOf, rowLens } from "@/domain/people/cast";
import { shownIn } from "@/domain/people/people-in";
import { plan, runCount, runsSaid, summary } from "@/domain/recipe/batch";
import { canvas, clipShape, firstGuess } from "@/domain/recipe/clip";
import { compose, soundOf } from "@/domain/recipe/compose";
import { EMPTY, phrase, type Recipe, type VideoSettings } from "@/domain/recipe/recipe";

const NONE = { lead: [], of: {} };
const base: Recipe = {
  ...EMPTY,
  count: 2,
  seed: 5,
  cast: [
    { ...EMPTY.cast[0], savedId: "mia", who: [phrase("freckled", ["tanned"])], wear: [phrase("a red coat")] },
  ],
  scene: { ...EMPTY.scene, where: [phrase("street at night")] },
};
const video = (v: Partial<VideoSettings> = {}): Recipe => ({
  ...base,
  mode: "video",
  video: {
    ...EMPTY.video,
    motion: [phrase("she turns around", ["she walks away"])],
    sound: [phrase("rain")],
    ...v,
  },
});

describe("which rows a Generate reads", () => {
  it("leaves the picture's out of a clip from an image: neither its prompt nor its count has them", () => {
    const r = video({ start: "img" });
    expect(compose(r, NONE)).toBe("She turns around.");
    expect(soundOf(r)).toBe("Rain.");
    expect(runCount(r)).toBe(2); // motion's versions, not the skin's
    expect(plan(r, NONE).map((x) => x.prompt)).toEqual(["She turns around.", "She walks away."]);
    expect(summary(r)).toBe("2 clips: 2 motion");
  });
  it("puts what moves after the picture in a clip from words", () => {
    const r = video();
    expect(compose(r, NONE)).toBe(
      "A woman, freckled, wearing a red coat. In a street at night. She turns around.",
    );
    expect(runCount(r)).toBe(4);
  });
  it("never lets the clip's rows into an image, nor multiply it", () => {
    const r: Recipe = { ...video({ start: "img" }), mode: "image" };
    expect(compose(r, NONE)).not.toContain("turns");
    expect(soundOf(r)).toBe("");
    expect(runCount(r)).toBe(4); // two skins, two seeds
  });
  it("leads with every trigger word when nobody is described", () => {
    const triggers = { lead: ["grainy"], of: { mia: ["mi4"] } };
    expect(compose(video({ start: "img" }), triggers)).toBe("grainy. mi4. She turns around.");
  });
  it("reads a recipe from before clips as an image's", () => {
    const { mode: _, video: __, ...old } = base;
    expect(runCount(old as Recipe)).toBe(4);
    expect(plan(old as Recipe, NONE)).toHaveLength(4);
  });
});

describe("seeds", () => {
  it("are the clip's own", () => {
    const [first] = plan(video({ start: "img", seed: 40, count: 1 }), NONE);
    expect(first.seed).toBe(40);
    expect(first.recipe.video).toMatchObject({ seed: 40, count: 1 });
    expect(first.recipe).toMatchObject({ seed: 5, count: 2 }); // the image's stay
    expect(runsSaid(video({ motion: [], start: "img" }))).toBe("1 clip");
  });
  it("leave the rows a clip did not read as they were written", () => {
    const [first] = plan(video({ start: "img" }), NONE);
    expect(first.recipe.video.motion[0].versions).toEqual([]);
    expect(first.recipe.cast[0].who[0].versions).toEqual(["tanned"]);
  });
});

describe("stored recipes", () => {
  it("from before clips open in Image mode, with a clip's defaults", () => {
    const { mode: _, video: __, ...old } = base;
    const r = parseRecipe(JSON.parse(JSON.stringify(old)));
    expect(r.mode).toBe("image");
    expect(r.video).toEqual(EMPTY.video);
  });
  it("keep a clip's settings, and drop what is not one", () => {
    const r = video({ start: "img", seconds: 8, quality: "best", aspect: "9:16", seed: 3, count: 4 });
    expect(parseRecipe(JSON.parse(JSON.stringify(r)))).toEqual(r);
    const odd = parseRecipe({
      mode: "film",
      video: { start: 5, seconds: 60, quality: "max", aspect: "7:1", count: 99, loras: [{}] },
    });
    expect(odd.mode).toBe("image");
    expect(odd.video).toEqual({ ...EMPTY.video, count: 4 });
  });
});

describe("a clip's rows in the editor", () => {
  it("are read and changed like any other row", () => {
    const at = { key: CLIP, row: "motion" } as const;
    const r = rowLens(at).edit(video(), (xs) => [...xs, phrase("wind")]);
    expect(phrasesOf(r, at).map((p) => p.t)).toEqual(["she turns around", "wind"]);
    expect(r.video.sound).toHaveLength(1);
  });
});

describe("the size and time of a clip", () => {
  it("is what the server draws", () => {
    // as graphs.canvas (tests/test_video.py)
    expect(canvas({ width: 1024, height: 1024 })).toEqual({ width: 768, height: 768 });
    expect(clipShape("16:9")).toEqual({ width: 1344, height: 768 });
    expect(clipShape("9:16")).toEqual({ width: 768, height: 1344 });
  });
  it("is guessed from the measured ones", () => {
    expect(firstGuess(5, "fast", { width: 768, height: 768 })).toBe(63);
    expect(firstGuess(5, "fast", { width: 1024, height: 1024 })).toBeCloseTo(133, -1);
    expect(firstGuess(5, "best", { width: 1024, height: 1024 })).toBeCloseTo(344, -1);
  });
});

const shot = (id: string, more: Partial<Render>) => ({ id, ...more }) as Render;

describe("who an image shows", () => {
  it("is the characters its recipe put in it and those an edit dressed", () => {
    const unwritten = { ...EMPTY.cast[0], id: "p2", savedId: "lea" };
    const recipe = { ...base, cast: [...base.cast, unwritten] };
    expect(shownIn(shot("a", { recipe }))).toEqual(["mia"]);
    const edit = { target: "", prompt: "", people: [{ name: "Ann", who: "ann", face: true }] };
    expect(shownIn(shot("b", { recipe, edit }))).toEqual(["mia", "ann"]);
    expect(shownIn(shot("c", { uploaded: "x.jpg" }))).toEqual([]);
  });
});

describe("LoRAs that do not say what they are for", () => {
  it("wait, unless a character's list for the family says it", () => {
    const l = { name: "grain", strength: 1, on: true };
    expect(unmarked(l, [])).toBe(true);
    expect(unmarked(l, [{ name: "grain", trigger: "" }])).toBe(true);
    expect(unmarked(l, [{ name: "grain", trigger: "", family: "h3" }])).toBe(false);
    expect(unmarked({ ...l, from: "mia" }, [])).toBe(false);
  });
});

describe("the library's kinds", () => {
  const clip = shot("clip", { video: { seconds: 5, quality: "fast", sound: "" } });
  const image = shot("image", {});
  it("show images or clips", () => {
    const kinds = ["", "image", "clip"] as const;
    expect(
      kinds.map((kind) => applyFilter([clip, image], { ...NO_FILTER, kind }, []).map((r) => r.id)),
    ).toEqual([["clip", "image"], ["image"], ["clip"]]);
  });
  it("go once there are no clips left", () =>
    expect(inEffect({ ...NO_FILTER, kind: "clip" }, [image], []).kind).toBe(""));
});
