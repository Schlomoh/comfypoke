import { describe, expect, it } from "vitest";

import { fits, unmarked, withNamed } from "@/domain/looks/loras";
import { parseRecipe } from "@/domain/parse";
import { qualityOf, sampling, withCheckpoint } from "@/domain/recipe/clip";
import { H3 } from "@/domain/recipe/h3.fixture";
import { EMPTY } from "@/domain/recipe/recipe";

describe("how a clip is sampled", () => {
  it("fills in what is not set: the steps go with the turbo LoRA", () => {
    expect(sampling(EMPTY.video, H3)).toEqual({
      unet: "h3.safetensors",
      turbo: true,
      steps: 8,
      sampler: "res_multistep",
      scheduler: "simple",
    });
    expect(sampling({ ...EMPTY.video, turbo: false }, H3).steps).toBe(20);
    expect(sampling({ ...EMPTY.video, steps: 99 }, H3).steps).toBe(30);
  });
  it("is Fast or Best only as they are, and by hand otherwise", () => {
    expect(qualityOf(EMPTY.video, H3)?.id).toBe("fast");
    expect(qualityOf({ ...EMPTY.video, turbo: false }, H3)?.id).toBe("best");
    expect(qualityOf({ ...EMPTY.video, turbo: false, steps: 8 }, H3)).toBeUndefined();
  });
  it("gives a checkpoint with a turbo merged in few steps and no second turbo, and the usual ones back after it", () => {
    const merged = withCheckpoint(EMPTY.video, H3, "remix_h3_turbo.safetensors");
    expect(merged).toMatchObject({ unet: "remix_h3_turbo.safetensors", turbo: false, steps: 8 });
    expect(withCheckpoint(merged, H3, "h3.safetensors")).toMatchObject({
      unet: null,
      turbo: true,
      steps: null,
    });
  });
  it("opens a recipe from when there was only Fast and Best", () => {
    expect(parseRecipe({ video: { quality: "best" } }).video.turbo).toBe(false);
    expect(parseRecipe({ video: { quality: "fast" } }).video.turbo).toBe(true);
  });
});

describe("a LoRA whose file name says H3", () => {
  const l = { name: "walk_h3.safetensors", strength: 1, on: true };
  it("is made for it until its note says otherwise, and keeps its trigger", () => {
    expect(unmarked(l, withNamed([], H3))).toBe(false);
    expect(fits(l.name, withNamed([], H3), "krea2")).toBe(false);
    expect(withNamed([{ name: l.name, trigger: "wlk" }], H3)).toEqual([
      { name: l.name, trigger: "wlk", family: "h3" },
    ]);
    expect(withNamed([{ name: l.name, trigger: "", family: "krea2" }], H3)[0].family).toBe("krea2");
    expect(unmarked({ ...l, name: "grain.safetensors" }, withNamed([], H3))).toBe(true);
  });
});
