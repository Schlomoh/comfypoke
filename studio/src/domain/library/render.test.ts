import { describe, expect, it } from "vitest";

import { describe as said, extension, fileName } from "@/domain/format";
import { incomplete } from "@/domain/library/job";
import { kindOf } from "@/domain/library/lineage";
import { recordOf } from "@/domain/library/record";
import {
  enhancedSaid,
  isPicture,
  pictureBehind,
  withUpscales,
  type Params,
  type Render,
} from "@/domain/library/render";

const params: Params = {
  unet: "krea2_turbo_bf16.safetensors",
  family: "krea2",
  prompt: "a street",
  negative: "",
  width: 1024,
  height: 1024,
  steps: 8,
  cfg: 1,
  seed: 7,
  loras: [],
};
const image: Render = { ...params, id: "image", createdAt: 1, seconds: 5, best: true, title: "Rain" };
const sent: Params = {
  ...params,
  unet: "minimax_h3_fl2va_pruned_int8_convrot.safetensors",
  family: "h3",
  prompt: "she turns",
  video: { seconds: 5, quality: "fast", sound: "rain" },
};
const clip = recordOf(
  { id: "clip", params: sent, seconds: 63, size: { width: 768, height: 768 } },
  { from: image },
);

describe("a finished job", () => {
  it("is kept only with all of it: a clip needs its video and its first frame", () => {
    expect(incomplete(params, { image: "png" })).toBeNull();
    expect(incomplete(sent, { image: "png", video: "mp4" })).toBeNull();
    expect(incomplete(sent, { image: "png" })).toContain("no clip");
    expect(incomplete(sent, { image: "", video: "mp4" })).toContain("no image");
  });
});

describe("a clip", () => {
  it("is a work of its own, with what it was asked for and a link to its image", () => {
    expect(clip).toMatchObject({
      ...sent,
      id: "clip",
      source: "image",
      width: 768,
      height: 768,
      seconds: 63,
    });
    expect(clip.best).toBeUndefined();
    expect(clip.title).toBeUndefined();
    expect(kindOf(clip)).toBe("clip");
  });
  it("is no picture to edit or upscale", () => {
    expect(isPicture(clip)).toBe(false);
    expect(isPicture(image)).toBe(true);
  });
  it("stays when its image is deleted, unlike an upscale", () => {
    const up: Render = {
      ...image,
      id: "up",
      source: "image",
      upscale: { megapixels: 4, prompt: "", denoise: 0 },
    };
    expect([...withUpscales(["image"], [image, clip, up])]).toEqual(["image", "up"]);
  });
  it("enhanced is a clip of its own that goes with the one it was made from, and leads back to its image", () => {
    const asked = { ...sent, family: "enhance", video: { seconds: 5 }, prompt: "" };
    const made = recordOf(
      { id: "sharp", params: asked, seconds: 14, size: { width: 1080, height: 1080 } },
      { upscaleOf: clip, enhance: { sharper: true, smoother: true } },
    );
    expect(made).toMatchObject({
      prompt: clip.prompt,
      video: clip.video,
      source: "clip",
      width: 1080,
      seconds: 14,
    });
    expect(kindOf(made)).toBe("enhanced");
    expect(enhancedSaid({ sharper: true, smoother: true })).toBe("1080p · 48 fps");
    const all = [image, clip, made];
    expect([...withUpscales(["clip"], all)]).toEqual(["clip", "sharp"]);
    expect(pictureBehind(made, all)).toBe(image);
    expect(pictureBehind(made, [made])).toBeUndefined();
  });
  it("leaves the device as an MP4 and reads by its model's name and length", () => {
    expect(`${fileName(clip)}.${extension(clip)}`).toBe("studio-7.mp4");
    expect(extension(image)).toBe("png");
    expect(said(clip)).toBe("MiniMax H3 · 5 s · 768×768 · 8 st · cfg 1 · seed 7");
  });
});
