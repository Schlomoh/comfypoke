import { describe, expect, it } from "vitest";

import type { Render } from "@/domain/library/render";
import { parseRecipe } from "@/domain/parse";
import { SHOT, STYLE } from "@/domain/presets/scene";
import { plan, runCount } from "@/domain/recipe/batch";
import { LOOKS, putLook } from "@/domain/recipe/camera";
import { clipBlocked } from "@/domain/recipe/clip";
import { compose } from "@/domain/recipe/compose";
import { H3 } from "@/domain/recipe/h3.fixture";
import { marking, markedParts } from "@/domain/recipe/marked";
import { EMPTY, phrase, type Recipe, type VideoSettings } from "@/domain/recipe/recipe";
import { animated, clipReused, unanimated } from "@/domain/recipe/restore";
import { gist, script, spokenNames, untold } from "@/domain/recipe/script";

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

describe("a look in a clip", () => {
  const [phone] = LOOKS;
  const scene = { ...EMPTY.scene, ...putLook(EMPTY.scene, phone) };
  it("is a video, not the photo it is of a picture, as is a version of it", () => {
    const now = { ...clip({}), scene };
    for (const text of [script(now, NONE), gist(now, NONE)])
      expect(text).toContain("phone video, true-to-life colors, casually filmed from a few steps away");
    for (const l of LOOKS) {
      const style = [phrase("a drawing", [l.style])];
      const all = script({ ...clip({}), scene: { ...EMPTY.scene, style } }, NONE, (p) => p.versions[0]);
      expect(all).not.toMatch(/photo/i);
      expect(all).toContain(l.clip.slice(1));
    }
  });
  it("is one with every preset too", () => {
    for (const g of [...STYLE, ...SHOT])
      for (const t of g.items) {
        const now = { ...clip({}), scene: { ...EMPTY.scene, style: [phrase(t)] } };
        expect(script(now, NONE)).not.toMatch(/photo|snapshot/i);
      }
  });
  it("is one when it is compared, in what is sent of each", () => {
    const style = [phrase(phone.style, [LOOKS[3].style])];
    const refs = { ...clip({ referenced: true }), scene: { ...EMPTY.scene, style } };
    for (const r of [{ ...clip({}), scene: { ...EMPTY.scene, style } }, refs]) {
      const sent = plan(r, NONE).map((x) => `${x.prompt} ${x.script}`);
      expect(sent).toHaveLength(2);
      for (const text of sent) expect(text).not.toMatch(/photo/i);
    }
  });
  it("stays a photo in an image's prompt, and leaves what is typed alone", () => {
    expect(compose({ ...EMPTY, scene }, NONE)).toContain("nedited everyday photo");
    const style = [phrase("a photo album on a table")];
    expect(script({ ...clip({}), scene: { ...EMPTY.scene, style } }, NONE)).toContain("photo album");
  });
});

const own = (words: string) => `The person (S1) says: <d>[English] ${words}</d>`;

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
  it("takes nobody for a speaker who does not read as one", () => {
    for (const words of [
      "I have one rule: never look back.",
      "Listen: I am leaving.",
      "The train is at 10:30.",
    ])
      expect(said([words])).toBe(own(words));
    expect(said(['"Wait: stop!"'])).toBe(own("Wait: stop!"));
    expect(said(["the woman:Hi there"])).toBe("The woman (S1) says: <d>[English] Hi there</d>");
  });
  it("tells of a name that would be spoken, and reads the same whoever is in the cast", () => {
    const r = clip({
      start: "img",
      speech: [phrase("Mia, softly: Hi."), phrase("she: Yes."), phrase('"Listen: no."')],
    });
    expect(spokenNames(r)).toEqual(["Mia, softly"]);
    const versions = [phrase("the woman: Hi.", ["Leo: Hey."]), phrase("she: Bye.", ["Leo: Bye."])];
    expect(spokenNames(clip({ speech: versions }))).toEqual(["Leo"]); // each version is a clip that would speak it
    const mia = { ...r, cast: [{ ...EMPTY.cast[0], name: "Mia" }] };
    expect(script(mia, NONE)).toBe(script(r, NONE));
  });
  it("shows a line's versions as they are sent, whoever says them", () => {
    const speech = [phrase('the woman: "Hi."', ["the man: Hey."]), phrase("the woman: Bye.")];
    const r = clip({ start: "img", speech });
    const shown = markedParts(script(r, NONE, marking))
      .map((p) => p.text)
      .join("");
    expect(shown).toContain(
      "The woman (S1) says: <d>[English] Hi.</d> / The man (S1) says: <d>[English] Hey.</d>",
    );
    expect(shown).toContain("The woman (S1) says: <d>[English] Bye.</d>");
    const [first, second] = plan(r, NONE);
    for (const l of first.script?.match(/The \w+ \(S\d\).*?<\/d>/g) ?? []) expect(shown).toContain(l);
    expect(second.script).toContain("The man (S1) says: <d>[English] Hey.</d> The woman (S2)");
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
  it("may be one sentence on the picture", () => {
    const one = "[Shot 1] The scene shown in <Picture 1> continues as she turns around and waves.";
    const its = clip({
      start: "img",
      written: `integrated_multimodal_description: ${one}\n\nnon_diegetic_music: N/A`,
    });
    expect(clipBlocked(its, H3, "image")).toBeNull();
    expect(gist(its, NONE)).toBe("The scene shown in <Picture 1> continues as she turns around and waves.");
    const bare = clip({
      written: "integrated_multimodal_description: [Shot 1] The scene shown in <Picture 1> continues.",
    });
    expect(gist(bare, NONE)).not.toBe("");
  });
  it("is put away by Animate, and back with its Undo", () => {
    const now = animated(r, "new");
    expect(now.video.written).toBeNull();
    expect(unanimated(now, r).video.written).toBe(mine);
    const since = { ...now, video: { ...now.video, written: "since" } };
    expect(unanimated(since, r).video.written).toBe("since");
  });
  it("read no people and no scene, so Reuse leaves those of now", () => {
    const made = {
      id: "c",
      seed: 1,
      recipe: { ...r, video: { ...r.video, start: null } },
    } as unknown as Render;
    const now: Recipe = { ...EMPTY, scene: { ...EMPTY.scene, where: [phrase("a beach")] } };
    expect(clipReused(now, made)).toMatchObject({ scene: now.scene, video: { written: mine } });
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
    const runs = plan(r, NONE);
    expect(new Set(runs.map((x) => x.script)).size).toBe(4);
    for (const run of runs) {
      expect(runCount(run.recipe)).toBe(1); // Reuse of one brings back that one
      expect(script(run.recipe, NONE)).toBe(run.script);
    }
    expect(markedParts(script(r, NONE, marking)).some((p) => p.varied && p.text === "piano / drums")).toBe(
      true,
    );
  });
});
