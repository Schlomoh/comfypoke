import { describe, expect, it } from "vitest";

import { fits, unmarked, withNamed } from "@/domain/looks/loras";
import { parseRecipe } from "@/domain/parse";
import { ofQuality, qualityOf, sampling, withCheckpoint } from "@/domain/recipe/clip";
import { H3 } from "@/domain/recipe/h3.fixture";
import { EMPTY } from "@/domain/recipe/recipe";

describe("how a clip is sampled", () => {
  const usual = EMPTY.video;
  const remix = { ...usual, unet: "remix_h3_turbo.safetensors" };
  it("fills in what is not set: the steps go with the turbo LoRA", () => {
    expect(sampling(usual, H3)).toEqual({
      unet: "h3.safetensors",
      turbo: true,
      steps: 8,
      sampler: "res_multistep",
      scheduler: "simple",
    });
    expect(sampling({ ...usual, turbo: false }, H3).steps).toBe(20);
    expect(sampling({ ...usual, steps: 99 }, H3).steps).toBe(30);
  });
  it("never puts a turbo over a merged-in one: not by default, by Fast, by Best or by picking the checkpoint", () => {
    expect(sampling(remix, H3)).toMatchObject({ turbo: false, steps: 8 });
    expect(qualityOf(remix, H3)?.id).toBe("fast");
    for (const q of H3.qualities) {
      const set = { ...remix, ...ofQuality(remix, H3, q) };
      expect(sampling(set, H3)).toMatchObject({ turbo: false, steps: q.steps });
      expect(qualityOf(set, H3)?.id).toBe(q.id);
    }
    const picked = withCheckpoint({ ...usual, turbo: true }, H3, "remix_h3_turbo.safetensors");
    expect(sampling(picked, H3).turbo).toBe(false);
    expect(sampling({ ...remix, turbo: true }, H3).turbo).toBe(true); // asked for by hand
  });
  it("is Fast or Best only as they are, and by hand otherwise", () => {
    for (const q of H3.qualities)
      expect(qualityOf({ ...usual, ...ofQuality(usual, H3, q) }, H3)?.id).toBe(q.id);
    expect(qualityOf({ ...usual, turbo: false, steps: 8 }, H3)).toBeUndefined();
  });
  it("keeps what was set by hand when the checkpoint changes", () => {
    const mine = { ...usual, turbo: false, steps: 25, sampler: "euler" };
    expect(withCheckpoint(mine, H3, "other_h3.safetensors")).toEqual({
      ...mine,
      unet: "other_h3.safetensors",
    });
    expect(
      withCheckpoint(withCheckpoint(usual, H3, "remix_h3_turbo.safetensors"), H3, "h3.safetensors"),
    ).toEqual(usual);
  });
  it("opens a recipe from when there was only Fast and Best", () => {
    expect(sampling(parseRecipe({ video: { quality: "best" } }).video, H3)).toMatchObject({
      turbo: false,
      steps: 20,
    });
    expect(sampling(parseRecipe({ video: { quality: "fast" } }).video, H3)).toMatchObject({
      turbo: true,
      steps: 8,
    });
  });
});

describe("a LoRA whose file name says H3", () => {
  const l = { name: "walk_h3.safetensors", strength: 1, on: true };
  it("is made for it until its note says otherwise, and keeps its trigger", () => {
    expect(unmarked(l, withNamed([], H3))).toBe(false);
    expect(fits(l, withNamed([], H3), "krea2")).toBe(false);
    expect(fits({ ...l, from: "mia" }, withNamed([], H3), "krea2")).toBe(true); // hers for Krea 2, by her list
    expect(withNamed([{ name: l.name, trigger: "wlk" }], H3)).toEqual([
      { name: l.name, trigger: "wlk", family: "h3", named: true },
    ]);
    expect(withNamed([{ name: l.name, trigger: "", family: "krea2" }], H3)[0].family).toBe("krea2");
    expect(unmarked({ ...l, name: "grain.safetensors" }, withNamed([], H3))).toBe(true);
  });
});
