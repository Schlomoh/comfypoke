import { describe, expect, it } from "vitest";

import { applyFilter, inEffect, NO_FILTER } from "@/domain/library/library-filter";
import type { Render } from "@/domain/library/render";
import { unmarked } from "@/domain/looks/loras";
import { parseRecipe } from "@/domain/parse";
import { CLIP, phrasesOf, rowLens } from "@/domain/people/cast";
import { shownIn } from "@/domain/people/people-in";
import { plan, runCount, runsSaid, summary } from "@/domain/recipe/batch";
import { canvas, clipBlocked, clipShape, firstGuess } from "@/domain/recipe/clip";
import { compose, soundOf } from "@/domain/recipe/compose";
import { H3 } from "@/domain/recipe/h3.fixture";
import { EMPTY, phrase, type Recipe, type VideoSettings } from "@/domain/recipe/recipe";
import { animated, clipReused, imageReused, unanimated } from "@/domain/recipe/restore";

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
    const r = video({
      start: "img",
      keep: "the pose",
      seconds: 8,
      unet: "remix_h3.gguf",
      turbo: false,
      steps: 25,
      sampler: "euler",
      scheduler: "beta",
      aspect: "9:16",
      seed: 3,
      count: 4,
    });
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
    expect(firstGuess(5, 8, { width: 768, height: 768 })).toBe(63);
    expect(firstGuess(5, 8, { width: 1024, height: 1024 })).toBeCloseTo(133, -1);
    expect(firstGuess(5, 20, { width: 1024, height: 1024 })).toBeCloseTo(344, -1);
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

describe("what stops a clip from being sent", () => {
  it("is a start image that is gone or not there yet, nothing to say, or more than four", () => {
    const r = video({ start: "img" });
    expect(clipBlocked(r, H3, "image")).toBeNull();
    expect(clipBlocked(r, H3, "gone")).toContain("deleted");
    expect(clipBlocked(r, H3, "loading")).toBe("loading…");
    expect(clipBlocked(video({ start: "img", motion: [] }), H3, "image")).toBe("say what moves");
    expect(
      clipBlocked({ ...video({ motion: [] }), cast: EMPTY.cast, scene: EMPTY.scene }, H3, "none"),
    ).toContain("phrase");
    expect(clipBlocked(video({ start: "img", count: 2 }), H3, "image")).toBeNull(); // 2 motions, 2 seeds
    expect(clipBlocked(video({ start: "img", count: 3 }), H3, "image")).toContain("6 clips");
    expect(clipBlocked(video({ start: "img", unet: "gone_h3.safetensors" }), H3, "image")).toContain(
      "volume",
    );
  });
});

const made = (r: Recipe) =>
  shot("c", { seed: 77, recipe: r, video: { seconds: 5, quality: "fast", sound: "" } });

describe("Reuse", () => {
  const now: Recipe = { ...base, unet: "mine.safetensors", mode: "image", album: "here" };
  it("of a clip from an image brings back the clip and nothing it did not read", () => {
    const r = clipReused(now, made(video({ start: "img", count: 3 })));
    expect(r).toMatchObject({
      mode: "video",
      unet: "mine.safetensors",
      video: { start: "img", seed: 77, count: 1 },
    });
    expect(r.cast).toBe(now.cast);
  });
  it("of one from words brings the people and the scene too", () => {
    const other = { ...video(), scene: { ...EMPTY.scene, where: [phrase("a beach")] } };
    expect(clipReused(now, made(other)).scene.where[0].t).toBe("a beach");
  });
  it("of an image leaves what the next clip is set to", () => {
    const r = imageReused(video({ start: "img", seconds: 10 }), base);
    expect(r).toMatchObject({ mode: "image", seed: 5, video: { start: "img", seconds: 10 } });
  });
});

const lora = (name: string, from?: string) => ({ name, strength: 1, on: true, ...(from ? { from } : {}) });

describe("Animate undone", () => {
  it("brings the characters' LoRAs back as they were, and keeps what was added since", () => {
    const mine = { name: "grain", strength: 1, on: true };
    const hers = { name: "mia", strength: 0.4, on: false, from: "mia" };
    const before: Recipe = { ...video({ start: "old", loras: [mine, hers] }), mode: "image" };
    const now = animated(before, "new");
    expect(now).toMatchObject({ mode: "video", video: { start: "new" } });
    const later = { name: "later", strength: 1, on: true };
    // another image: hers went, someone else's came, one was added and one changed
    const his = { name: "leo", strength: 1, on: true, from: "leo" };
    const touched = { ...now, video: { ...now.video, loras: [his, { ...mine, strength: 2 }, later] } };
    const undone = unanimated(touched, before);
    expect(undone).toMatchObject({ mode: "image", video: { start: "old" } });
    expect(undone.video.loras).toEqual([{ ...mine, strength: 2 }, hers, later]);
  });
  it("puts a character's LoRA after the one it stood behind, wherever that is now", () => {
    const names = (was: ReturnType<typeof lora>[], own: string[]) => {
      const before = video({ loras: was });
      const now = { ...before, video: { ...before.video, loras: own.map((n) => lora(n)) } };
      return unanimated(now, before).video.loras.map((l) => l.name);
    };
    const was = [lora("a"), lora("hers1", "mia"), lora("b"), lora("hers2", "mia")];
    expect(names(was, ["a", "b"])).toEqual(["a", "hers1", "b", "hers2"]);
    expect(names(was, ["b"])).toEqual(["hers1", "b", "hers2"]); // a was removed since
    expect(names(was, ["b", "a"])).toEqual(["b", "hers2", "a", "hers1"]); // moved since
    expect(names(was, [])).toEqual(["hers1", "hers2"]);
    expect(names(was, ["a", "b", "new"])).toEqual(["a", "hers1", "b", "hers2", "new"]);
  });
  it("tells a character's LoRA from your own of the same file", () => {
    const before = video({ loras: [lora("x", "mia"), lora("x"), lora("y", "mia")] });
    const now = { ...before, video: { ...before.video, loras: [lora("x")] } };
    expect(unanimated(now, before).video.loras).toEqual(before.video.loras);
  });
});
