import { describe, expect, it } from "vitest";

import { fileName } from "@/domain/format";
import { canMeet, clipBefore, lengthWith, samplingOf, scriptOf } from "@/domain/library/extend";
import { isPart, type Job } from "@/domain/library/job";
import { recordOf } from "@/domain/library/record";
import { withUpscales, type Clip, type Params, type Render } from "@/domain/library/render";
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
const at = (unet: string, reminded: boolean) => samplingOf({ ...clip, unet }, H3, there, reminded);
const there = ["walk_h3.safetensors"];
const { extend } = H3;
if (!extend) throw new Error("the fixture can go on");

const video: Clip = {
  seconds: 5,
  turbo: false,
  sampler: "euler",
  scheduler: "beta",
  script: "the first script",
};
const picture: Render = { ...clip, id: "pic", video: undefined, width: 100 };

describe("the clip a part goes with", () => {
  it("is the one before Enhance, which has another size and speed", () => {
    expect(clipBefore(clip, [clip, enhanced])).toBe(clip);
    const twice = { ...enhanced, source: "sharp1" };
    expect(clipBefore(twice, [clip, { ...enhanced, id: "sharp1" }])).toBe(clip);
    expect(clipBefore(enhanced, [enhanced])).toBeUndefined();
    expect(clipBefore(picture, [picture])).toBeUndefined();
  });
  it("gets longer by less than the part is made at, and less again between two", () => {
    expect(lengthWith([clip], 8, extend)).toBeCloseTo(5.17 + 8 - 0.92);
    expect(lengthWith([clip, clip], 8, extend)).toBeCloseTo(2 * 5.17 + 8 - 2 * 0.92);
    const joined = { ...clip, video: { ...video, seconds: 10 }, continued: [] }; // ten, not the 10.13 of one made in one go
    expect(lengthWith([joined], 8, extend)).toBeCloseTo(10 + 8 - 0.92);
  });
  it("can meet any picture, and another clip of its size", () => {
    expect(canMeet(clip, picture)).toBe(true);
    expect(canMeet(clip, { ...clip, id: "b" })).toBe(true);
    for (const no of [clip, { ...clip, id: "b", width: 960 }, { ...enhanced, id: "b" }])
      expect(canMeet(clip, no)).toBe(false);
  });
});

describe("what a part is sampled with", () => {
  it("is what the clip was, without a LoRA that is gone", () => {
    expect(samplingOf(clip, H3, there, false)).toEqual({
      own: true,
      unet: params.unet,
      steps: 12,
      turbo: false,
      sampler: "euler",
      scheduler: "beta",
      loras: params.loras,
    });
    expect(samplingOf(clip, H3, [], false).loras).toEqual([]);
  });
  it("is what its last part was, when it has one", () => {
    const part = { text: "x", seconds: 5, unet: H3.unet, steps: 9, loras: [], seed: 1, video };
    expect(samplingOf({ ...clip, continued: [part] }, H3, there, false)).toMatchObject({
      unet: H3.unet,
      steps: 9,
    });
  });
  it("is the deploy's own when that checkpoint is gone or cannot do it", () => {
    const theirs = { own: false, unet: H3.unet, steps: 8, turbo: true, loras: [] };
    expect(at("deleted_h3.safetensors", false)).toMatchObject(theirs);
    expect(at("h3_ref2va.safetensors", false)).toMatchObject(theirs);
    expect(at("h3_ref2va.safetensors", true).own).toBe(true);
    expect(at("h3_hybrid_turbo.safetensors", true).own).toBe(true);
    expect(at("h3_hybrid_turbo.safetensors", false).own).toBe(true);
  });
  it("reads the first clips, which only kept their quality", () => {
    expect(samplingOf(old("best"), H3, there, false).turbo).toBe(false);
    expect(samplingOf(old("fast"), H3, there, false)).toMatchObject({
      turbo: true,
      sampler: "res_multistep",
    });
  });
});

describe("what H3 reads of a part", () => {
  const before = {
    ...video,
    script: "integrated: x\n\noverall_soundscape: Rain.\n\nnon_diegetic_music: Slow piano.",
  };
  const heard = "\n\noverall_soundscape: Rain.\n\nnon_diegetic_music: Slow piano.";
  const same = "without a cut, with the same people, clothes, place and light.";
  it("is what happens next, with the sound of before", () => {
    expect(scriptOf(before, " she walks off. ", { first: clip }, ["wlk"])).toBe(
      `integrated_multimodal_description: [Shot 1] wlk. The same shot goes on ${same} She walks off.${heard}`,
    );
  });
  it("names the picture on its other side", () => {
    expect(scriptOf(before, "she sits", { first: clip, last: picture }, [])).toContain(
      "She sits. By the end it arrives at the scene shown in <Picture 1>.",
    );
    expect(scriptOf(before, "she sits", { first: picture, last: clip }, [])).toContain(
      `[Shot 1] The scene shown in <Picture 1> continues. One shot ${same} She sits.`,
    );
    expect(scriptOf(before, "she sits", { first: clip, last: clip }, [])).not.toContain("<Picture");
  });
  it("is reminded of who is in it, whose picture is then the only one it names", () => {
    const said = scriptOf(before, "she sits", { first: clip, last: picture, reminder: picture }, ["wlk"]);
    expect(said).toBe(
      "subject_definitions:\n<Subject 1> is whoever is seen in <Picture 1>.\n\n" +
        "summary:\n[reference generation] The target video shows <Subject 1>. She sits.\n\n" +
        "retention_analysis:\n<Subject 1> (appears in [Shot 1]): fully_preserved - the face, hair and clothes are retained.\n\n" +
        `detailed_description:\n[Shot 1] wlk. The same shot goes on ${same} It shows <Subject 1>. She sits.${heard}`,
    );
  });
  it("finds the sound in a script from references too, and does without", () => {
    const refs = "summary:\nx\n\noverall_soundscape:\nWind.\n\nnon_diegetic_music:\nN/A";
    expect(scriptOf({ ...video, script: refs }, "x", {}, [])).toContain("overall_soundscape: Wind.\n\n");
    const close = "overall_soundscape: Rain.\nnon_diegetic_music: Piano.";
    expect(scriptOf({ ...video, script: close }, "x", {}, [])).toContain(
      "Rain.\n\nnon_diegetic_music: Piano.",
    );
    for (const gap of ["\n", "\n\n"]) {
      const empty = `overall_soundscape:${gap}non_diegetic_music: Piano.`;
      expect(scriptOf({ ...video, script: empty }, "x", {}, [])).toMatch(
        /soundscape: Natural ambient.*\n\nnon_diegetic_music: Piano\.$/,
      );
    }
    expect(scriptOf({ seconds: 5 }, "x", {}, [])).toMatch(/Natural ambient.*\n\nnon_diegetic_music: N\/A$/);
  });
});

describe("a clip that went on", () => {
  const sent = {
    ...params,
    unet: H3.unet,
    loras: [],
    seed: 9,
    prompt: "she walks",
    video: { seconds: 8, script: "the part's" },
  };
  const done = (id: string) => ({ id, params: sent, seconds: 80, size: { width: 768, height: 960 } });
  const longer = recordOf(done("b"), {
    continueOf: clip,
    part: { text: "she walks", seconds: 8, total: 12.08 },
  });
  it("is how the clip was made, with what each part was made with", () => {
    expect(longer).toMatchObject({
      id: "b",
      source: "clip",
      best: false,
      album: "a",
      prompt: "she turns",
      seed: 7,
      unet: params.unet,
      loras: params.loras,
      video: { ...video, seconds: 12.08 },
      continued: [
        { text: "she walks", seconds: 8, seed: 9, unet: H3.unet, loras: [], video: { script: "the part's" } },
      ],
    });
    const again = { text: "she waves", seconds: 5, total: 16.33, before: true, other: "pic" };
    expect(recordOf(done("c"), { continueOf: longer, part: again }).continued).toMatchObject([
      { text: "she walks" },
      { text: "she waves", before: true, other: "pic" },
    ]);
  });
  it("has a file name of its own, though its seed is the first one's", () => {
    expect(fileName(longer)).not.toBe(fileName(clip));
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
