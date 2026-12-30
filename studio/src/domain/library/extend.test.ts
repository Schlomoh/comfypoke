import { describe, expect, it } from "vitest";

import { clipBefore, lengthWith, samplingOf, scriptAfter } from "@/domain/library/extend";
import { isPart, type Job } from "@/domain/library/job";
import { recordOf } from "@/domain/library/record";
import { withUpscales, type Params, type Render } from "@/domain/library/render";
import { H3 } from "@/domain/recipe/h3.fixture";

const params: Params = {
  unet: "remix_h3_turbo.safetensors",
  family: "h3",
  prompt: "she turns",
  negative: "",
  width: 768,
  height: 960,
  steps: 12,
  cfg: 1,
  seed: 7,
  loras: [{ name: "walk_h3.safetensors", strength: 0.8 }],
  video: { seconds: 5, turbo: false, sampler: "euler", scheduler: "beta", script: "the first script" },
};
const clip: Render = {
  ...params,
  id: "clip",
  createdAt: 1,
  seconds: 60,
  best: true,
  album: "a",
  title: "Rain",
};
const enhanced: Render = { ...clip, id: "sharp", source: "clip", enhance: { sharper: true, smoother: true } };
const old = (quality: string) => ({ ...clip, unet: H3.unet, video: { seconds: 5, quality } });
const there = ["walk_h3.safetensors"];
const { extend } = H3;
if (!extend) throw new Error("the fixture can go on");

describe("the clip a part goes after", () => {
  it("is the one before Enhance, which has another size and speed", () => {
    expect(clipBefore(clip, [clip, enhanced])).toBe(clip);
    expect(clipBefore({ ...enhanced, source: "sharp1" }, [clip, { ...enhanced, id: "sharp1" }])).toBe(clip);
    expect(clipBefore(enhanced, [enhanced])).toBeUndefined();
    expect(clipBefore({ ...clip, video: undefined }, [clip])).toBeUndefined();
  });
  it("gets longer by less than the part is made at", () => {
    expect(lengthWith({ seconds: 5 }, 8, extend)).toBeCloseTo(12.08);
  });
});

describe("what a part is sampled with", () => {
  it("is what the clip was, without a LoRA that is gone", () => {
    const { own, ...how } = samplingOf(clip, H3, there);
    expect(own).toBe(true);
    expect(how).toEqual({
      unet: params.unet,
      steps: 12,
      turbo: false,
      sampler: "euler",
      scheduler: "beta",
      loras: params.loras,
    });
    expect(samplingOf(clip, H3, []).loras).toEqual([]);
  });
  it("is the deploy's own when that checkpoint is gone, or only draws from references", () => {
    for (const unet of ["deleted_h3.safetensors", "h3_ref2va.safetensors"])
      expect(samplingOf({ ...clip, unet }, H3, there)).toMatchObject({
        own: false,
        unet: H3.unet,
        steps: 8,
        turbo: true,
        loras: [],
      });
  });
  it("reads the first clips, which only kept their quality", () => {
    expect(samplingOf(old("best"), H3, there).turbo).toBe(false);
    expect(samplingOf(old("fast"), H3, there)).toMatchObject({ turbo: true, sampler: "res_multistep" });
  });
});

describe("what H3 reads of a part", () => {
  const before = "integrated: x\n\noverall_soundscape: Rain.\n\nnon_diegetic_music: Slow piano.";
  it("is what happens next, with the sound of before", () => {
    expect(scriptAfter({ seconds: 5, script: before }, " she walks off. ", ["wlk"])).toBe(
      "integrated_multimodal_description: [Shot 1] wlk. The same shot goes on without a cut, with the same people, clothes, place and light. She walks off.\n\n" +
        "overall_soundscape: Rain.\n\nnon_diegetic_music: Slow piano.",
    );
  });
  it("finds the sound in a script from references too, and does without", () => {
    const refs = "summary:\nx\n\noverall_soundscape:\nWind.\n\nnon_diegetic_music:\nN/A";
    expect(scriptAfter({ seconds: 5, script: refs }, "x", [])).toContain("overall_soundscape: Wind.\n\n");
    expect(scriptAfter({ seconds: 5 }, "x", [])).toMatch(/Natural ambient.*\n\nnon_diegetic_music: N\/A$/);
  });
});

describe("a clip that went on", () => {
  const sent = { ...params, seed: 9, prompt: "she walks", video: { seconds: 8, script: "the part's" } };
  const done = (id: string) => ({ id, params: sent, seconds: 80, size: { width: 768, height: 960 } });
  const longer = recordOf(done("b"), {
    continueOf: clip,
    part: { text: "she walks", seconds: 8, total: 12.08 },
  });
  it("is all of it, with its parts, beside the one before", () => {
    expect(longer).toMatchObject({
      id: "b",
      source: "clip",
      seed: 9,
      best: false,
      album: "a",
      prompt: "she turns",
      video: { seconds: 12.08, script: "the first script" },
      continued: [{ text: "she walks", seconds: 8 }],
    });
    const again = recordOf(done("c"), {
      continueOf: longer,
      part: { text: "she waves", seconds: 5, total: 16.33 },
    });
    expect(again.continued?.map((p) => p.text)).toEqual(["she walks", "she waves"]);
  });
  it("stays when the one before is deleted", () => {
    expect([...withUpscales(["clip"], [clip, longer, enhanced])]).toEqual(["clip", "sharp"]);
  });
  it("is told from a clip made of an image, and from an enhanced one, while it is made", () => {
    const job = (over: Partial<Job>): Job => ({ id: "j", startedAt: 0, step: 0, steps: 0, params, ...over });
    expect(isPart(job({ source: "clip" }))).toBe(true);
    expect(isPart(job({}))).toBe(false);
    expect(isPart(job({ source: "clip", params: { ...params, family: "enhance" } }))).toBe(false);
  });
});
