import { describe, expect, it } from "vitest";

import { parseRecipe } from "@/domain/parse";
import { plan, runCount } from "@/domain/recipe/batch";
import { clipBlocked } from "@/domain/recipe/clip";
import { H3 } from "@/domain/recipe/h3.fixture";
import { marking, markedParts } from "@/domain/recipe/marked";
import { EMPTY, phrase, type Recipe, type VideoSettings } from "@/domain/recipe/recipe";
import { gist, script, untold } from "@/domain/recipe/script";

const NONE = { lead: [], of: {} };
const clip = (v: Partial<VideoSettings>): Recipe => ({
  ...EMPTY,
  mode: "video",
  scene: { ...EMPTY.scene, where: [phrase("street at night")] },
  video: { ...EMPTY.video, ...v },
});

const kept = (keep: string) => script(clip({ start: "img", keep }), NONE);
const said = (lines: string[], v: Partial<VideoSettings> = {}) =>
  script(clip({ start: "img", keep: "", speech: lines.map((l) => phrase(l)), ...v }), NONE)
    .split("\n\n")[0]
    .split("continues. ")[1];

describe("what H3 reads", () => {
  it("is three fields, none left out, on the picture the clip starts from", () => {
    const r = clip({ start: "img", motion: [phrase("she turns around")] });
    expect(script(r, NONE)).toBe(
      "integrated_multimodal_description: [Shot 1] The scene shown in <Picture 1> continues, keeping its people, their faces and clothes. She turns around.\n\n" +
        "overall_soundscape: Natural ambient sound that fits the scene.\n\n" +
        "non_diegetic_music: N/A",
    );
  });
  it("has the rows from words, and what is heard", () => {
    const r = clip({
      motion: [phrase("rain falls")],
      sound: [phrase("rain")],
      music: [phrase("slow piano"), phrase("low strings.")],
    });
    expect(script(r, NONE)).toBe(
      "integrated_multimodal_description: [Shot 1] In a street at night. Rain falls.\n\n" +
        "overall_soundscape: Rain.\n\nnon_diegetic_music: Slow piano, low strings.",
    );
  });
  it("keeps what it is told to, or leaves that to the model", () => {
    expect(kept("the pose.")).toContain("continues, keeping the pose.");
    for (const nothing of ["", " . "]) expect(kept(nothing)).toContain("<Picture 1> continues.");
  });
});

describe("speech", () => {
  it("puts who, how and the words where H3 looks for them, the words untouched", () => {
    expect(said(["the woman, softly: I get off at the next station."])).toBe(
      "The woman (S1), softly, says: <d>[English] I get off at the next station.</d>",
    );
    expect(said(['the man: "Ten past: run!"'], { language: "German" })).toBe(
      "The man (S1) says: <d>[German] Ten past: run!</d>",
    );
  });
  it("gives a speaker one number for all their lines", () => {
    const text = said(["the woman, softly: Hi.", "the man: Hello.", "The woman, laughing: You!"]);
    expect(text.match(/\(S\d\)/g)).toEqual(["(S1)", "(S2)", "(S1)"]);
  });
  it("is the person's when nobody is named, and a time is no name", () => {
    expect(said(["It's 10:30 already!"])).toBe("The person (S1) says: <d>[English] It's 10:30 already!</d>");
  });
  it("is enough for a clip, and in the library's words", () => {
    const r = clip({ start: "img", speech: [phrase("the man: Hello.")] });
    expect(clipBlocked(r, H3, "image")).toBeNull();
    expect(gist(r, NONE)).toBe("the man: Hello.");
  });
});

describe("a prompt written by hand", () => {
  const mine =
    "integrated_multimodal_description: [Shot 1] The scene shown in <Picture 1> continues, keeping her face. A dog. [Shot 2] At 00:03.500, a cat says: <d>[English] Hi.</d>\n\nnon_diegetic_music: N/A";
  const r = clip({
    written: mine,
    motion: [phrase("she turns", ["she walks"])],
    speech: [phrase("x", ["y"])],
    count: 2,
  });
  it("is sent as it stands, and no row multiplies it", () => {
    expect(runCount(r)).toBe(2); // its seeds
    const runs = plan(r, { lead: ["grainy"], of: {} });
    expect(runs.map((x) => x.script)).toEqual([mine, mine]);
    expect(runs[0].recipe.video.motion).toEqual(r.video.motion); // not read, so left as written
    expect(gist(r, NONE)).toBe("A dog. At 00:03.500, a cat says: [English] Hi.");
  });
  it("cannot be sent empty, and needs no row", () => {
    expect(
      clipBlocked({ ...r, video: { ...r.video, start: "img", motion: [], speech: [] } }, H3, "image"),
    ).toBeNull();
    expect(clipBlocked({ ...r, video: { ...r.video, written: " " } }, H3, "image")).not.toBeNull();
  });
  it("tells which trigger words it lacks", () => {
    expect(untold("GRAINY film of a dog", { lead: ["grainy"], of: { mia: ["mi4"] } })).toEqual(["mi4"]);
  });
  it("is kept with the recipe, and none is in one from before", () => {
    expect(parseRecipe(JSON.parse(JSON.stringify(r)))).toEqual(r);
    const { written: _, music: __, speech: ___, language: ____, ...old } = r.video;
    expect(parseRecipe({ ...r, video: old }).video).toMatchObject({
      written: null,
      music: [],
      speech: [],
      language: "English",
    });
  });
});

describe("versions", () => {
  it("of a line or the score are clips of their own, and stand out in the prompt", () => {
    const r = clip({
      start: "img",
      speech: [phrase("the man: Hi.", ["the man: Bye."])],
      music: [phrase("piano", ["drums"])],
    });
    expect(runCount(r)).toBe(4);
    expect(new Set(plan(r, NONE).map((x) => x.script)).size).toBe(4);
    expect(markedParts(script(r, NONE, marking)).some((p) => p.varied && p.text === "piano / drums")).toBe(
      true,
    );
  });
});
