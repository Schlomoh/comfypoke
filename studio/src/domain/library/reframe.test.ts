import { describe, expect, it } from "vitest";

import { fileName } from "@/domain/format";
import { kindOf } from "@/domain/library/lineage";
import { recordOf } from "@/domain/library/record";
import {
  cutOf,
  framed,
  pictureSaid,
  reframeBlocked,
  roomOf,
  wordsOf,
  workOn,
} from "@/domain/library/reframe";
import { withUpscales, type Params, type Render } from "@/domain/library/render";
import { shownIn } from "@/domain/people/people-in";
import { EMPTY, newPerson, phrase } from "@/domain/recipe/recipe";

const size = { width: 1000, height: 800 };
const none = { said: "", different: "" };
const at = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const inside = (box: ReturnType<typeof at>) => ({ box, past: false });

const params: Params = {
  unet: "krea2_turbo_bf16.safetensors",
  family: "krea2",
  prompt: "Close-up of a cat.",
  negative: "",
  width: 1000,
  height: 800,
  steps: 8,
  cfg: 1,
  seed: 7,
  loras: [],
};
const image: Render = { ...params, id: "a", createdAt: 1, seconds: 5 };

const past = (x: number, y: number) => cutOf(at(500 + x, 400 + y, 500, 400), roomOf(size, true), size).past;
const why = (box: ReturnType<typeof at>, beyond = false, ask = none) =>
  reframeBlocked({ box, past: beyond }, size, ask);

describe("the cut", () => {
  it("is in the picture's pixels, whether the frame has room past the edges or not", () => {
    expect(cutOf(at(10.4, 20, 300, 300.4), roomOf(size, false), size)).toEqual(inside(at(10, 20, 300, 300)));
    const room = roomOf(size, true);
    expect(room).toEqual({ width: 2000, height: 1600, x: 500, y: 400 });
    expect(cutOf(at(500, 400, 1000, 800), room, size)).toEqual(inside(at(0, 0, 1000, 800)));
  });
  it("along an edge stays inside it, halves of a pixel or not", () => {
    for (const [w, h, f] of [
      [1080, 1920, at(0, 1312.5, 1080, 607.5)],
      [1920, 1080, at(1312.5, 0, 607.5, 1080)],
    ] as const) {
      const full = { width: w, height: h };
      const cut = cutOf(f, roomOf(full, false), full);
      expect(cut.past).toBe(false);
      expect([cut.box.x + cut.box.w, cut.box.y + cut.box.h]).toEqual([w, h]);
    }
  });
  it("reaches past the edges on any one side", () => {
    expect([past(-1, 0), past(0, -1), past(501, 0), past(0, 401)]).toEqual([true, true, true, true]);
    expect([past(0, 0), past(500, 400)]).toEqual([false, false]);
  });
});

describe("what is done to it", () => {
  it("is only what it needs", () => {
    expect(workOn(inside(at(0, 0, 500, 400)), none)).toMatchObject({
      fill: false,
      sharpen: true,
      change: false,
    });
    expect(workOn({ box: at(-100, 0, 1400, 1000), past: true }, none)).toMatchObject({
      fill: true,
      sharpen: false,
    });
    expect(workOn(inside(at(0, 0, 1400, 1000)), none).any).toBe(false);
    expect(workOn(inside(at(0, 0, 1400, 1000)), { said: "a cat", different: "asleep" })).toMatchObject({
      change: true,
      any: true,
    });
  });
  it("comes back at about a megapixel in its shape, in 16s", () => {
    for (const box of [at(0, 0, 512, 640), at(0, 0, 300, 899), at(0, 0, 2048, 2048)]) {
      const { width, height } = framed(box);
      expect([width % 16, height % 16]).toEqual([0, 0]);
      expect(Math.abs(width / height / (box.w / box.h) - 1)).toBeLessThan(0.03);
      expect(width * height).toBeLessThan(1.03 * 1024 * 1024);
    }
  });
});

describe("a frame that cannot be made", () => {
  it("says why", () => {
    expect(why(at(0, 0, 255, 400))).toContain("too small");
    expect(why(at(-500, 0, 1200, 300), true)).toContain("too long");
    expect(why(at(-450, 0, 500, 400), true, { said: "a cat", different: "" })).toContain("keep more");
    expect(why(at(0, 0, 1000, 800))).toContain("a part of it");
    expect(why(at(-100, 0, 1000, 800), true)).toContain("say what");
    expect(why(at(0, 0, 500, 400), false, { said: " ", different: "asleep" })).toContain("say what");
  });
  it("is none when it only is a part, or all of it with a change", () => {
    expect(why(at(0, 0, 500, 400))).toBeNull();
    expect(why(at(0, 0, 1000, 800), false, { said: "a cat", different: "asleep" })).toBeNull();
    expect(why(at(-100, 0, 1200, 800), true, { said: "a cat", different: "" })).toBeNull();
  });
});

describe("its words", () => {
  it("put what is different first", () => {
    expect(wordsOf({ said: "A cat on a chair.", different: "it sleeps " })).toBe(
      "it sleeps. A cat on a chair.",
    );
    expect(wordsOf({ said: "A cat", different: "" })).toBe("A cat.");
  });
  const recipe = {
    ...EMPTY,
    cast: [{ ...newPerson("A"), who: [phrase("a tall woman")] }],
    scene: { ...EMPTY.scene, shot: [phrase("close-up of the face"), phrase("golden hour light")] },
  };
  const made = { ...image, recipe };
  it("leave out how it was framed, and keep the light", () => {
    const said = pictureSaid([made]);
    expect(said).toContain("tall woman");
    expect(said.toLowerCase()).toContain("golden hour light");
    expect(said.toLowerCase()).not.toContain("close-up");
  });
  it("have people in what an edit put on them, not in what was written, nor its label", () => {
    const cast = [
      { ...newPerson("Mia"), savedId: "m", who: [phrase("a tall woman")], wear: [phrase("a blue shirt")] },
      { ...newPerson("Ann"), who: [phrase("a short woman")], wear: [phrase("a gray coat")] },
    ];
    const dressed = (people: { name: string; who?: string; outfit?: string[] }[]): Render => ({
      ...image,
      id: "b",
      recipe: { ...recipe, cast },
      edit: { target: "", prompt: "Dress Mia", people: people.map((p) => ({ ...p, face: false })) },
    });
    const first = { ...image, recipe: { ...recipe, cast } };
    const said = pictureSaid([
      first,
      dressed([{ name: "?", who: "m", outfit: ["a red dress"] }, { name: "Ann" }]),
    ]);
    expect(said).toContain("red dress");
    expect(said).toContain("gray coat");
    expect(said).not.toMatch(/blue shirt|Dress Mia/);
    const one = dressed([{ name: "Ann", outfit: ["a red dress"] }]);
    const both: Render = {
      ...one,
      edit: {
        target: "",
        prompt: "Dress Ann",
        people: one.edit?.people,
        dress: { hold: "off", finish: null, pieces: ["a red dress"] },
      },
    };
    expect(pictureSaid([first, both]).match(/red dress/g)).toHaveLength(1); // the app records one dressed person so
    const other = pictureSaid([first, dressed([{ name: "Zoe", outfit: ["a hat", "boots"] }])]);
    expect(other).toContain("Wearing a hat, boots.");
    expect(other).toContain("blue shirt");
  });
  it("say what an edit put in, and start from the words of the last frame that had any", () => {
    const edit: Render = { ...made, id: "b", source: "a", edit: { target: "", prompt: "a red coat" } };
    expect(pictureSaid([made, edit])).toMatch(/tall woman.*A red coat\.$/s);
    const anew: Render = {
      ...edit,
      id: "c",
      edit: undefined,
      prompt: "asleep. a cat.",
      reframe: { box: at(0, 0, 9, 9), said: "a cat", different: "asleep" },
    };
    expect(pictureSaid([made, edit, anew])).toBe("asleep. a cat.");
    const cut: Render = { ...edit, id: "c", edit: undefined, reframe: { box: at(0, 0, 9, 9) } };
    expect(pictureSaid([made, edit, cut])).toContain("A red coat");
    const kept: Render = { ...cut, reframe: { box: at(0, 0, 9, 9), said: "a cat in a red coat" } };
    expect(pictureSaid([kept])).toBe("a cat in a red coat."); // the images it came from are gone
    expect(pictureSaid([{ ...image, prompt: "", uploaded: "x.jpg" }])).toBe("");
  });
});

describe("a picture framed anew", () => {
  const source: Render = {
    ...image,
    best: true,
    title: "Cat",
    album: "pets",
    draft: true,
    batch: "x",
    uploaded: "cat.jpg",
    upscale: { megapixels: 4, prompt: "", denoise: 0.3 },
    faceMatch: { face: "f", score: 0.5 },
  };
  const done = { id: "r", params: { ...params, prompt: "" }, seconds: 9, size: { width: 896, height: 1152 } };
  const record = recordOf(done, { reframeOf: source, reframe: { box: at(1, 2, 300, 400) } });
  it("keeps what it is of and where it is, not its source's marks", () => {
    expect(record).toMatchObject({ source: "a", album: "pets", prompt: image.prompt, seed: 7, width: 896 });
    for (const k of ["title", "draft", "batch", "upscale", "faceMatch"] as const)
      expect(record[k], k).toBeUndefined();
    expect(record.best).toBe(false);
    expect(kindOf(record)).toBe("reframe");
  });
  it("is in the words it was drawn with, and an edit of it is an edit", () => {
    const drawn = recordOf(
      { ...done, params: { ...params, prompt: "asleep. a cat." } },
      { reframeOf: source, reframe: { box: at(0, 0, 9, 9), said: "a cat", different: "asleep" } },
    );
    expect(drawn.prompt).toBe("asleep. a cat.");
    const edited = recordOf(done, { editOf: drawn, edit: { target: "", prompt: "a hat" } });
    expect(kindOf(edited)).toBe("edit");
    expect(edited.prompt).toBe("asleep. a cat.");
  });
  it("of a photo is still the photo until something is drawn", () => {
    expect(record.uploaded).toBe("cat.jpg");
    expect(kindOf(record)).toBe("reframe");
    const drawn = recordOf(
      { ...done, params: { ...params, prompt: "a cat.", unet: "x.safetensors", seed: 99 } },
      { reframeOf: source, reframe: { box: at(0, 0, 9, 9), said: "a cat" } },
    );
    expect(drawn).toMatchObject({ uploaded: undefined, unet: "x.safetensors", seed: 99 });
    const render = { ...image, id: "12345678-9" };
    const own = recordOf(done, { reframeOf: render, reframe: { box: at(0, 0, 9, 9) } });
    expect(fileName({ ...own, id: "abcdefgh-1" })).not.toBe(fileName(render));
  });
  it("shows whoever its source showed, also through an edit of it", () => {
    const put = { name: "Mia", who: "m", outfit: ["a hat"], face: false };
    const dressed: Render = { ...source, edit: { target: "", prompt: "Dress Mia", people: [put] } };
    const own = recordOf(done, { reframeOf: dressed, reframe: { box: at(0, 0, 9, 9) } });
    expect(shownIn(own)).toEqual(["m"]);
    expect(shownIn(recordOf(done, { editOf: own, edit: { target: "", prompt: "a hat" } }))).toEqual(["m"]);
  });
  it("stays when its source is deleted", () => {
    expect([...withUpscales(["a"], [source, record])]).toEqual(["a"]);
  });
});
