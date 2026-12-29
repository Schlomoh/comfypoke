import { describe, expect, it } from "vitest";

import type { Render } from "@/domain/library/render";
import { parseRecipe } from "@/domain/parse";
import { runCount } from "@/domain/recipe/batch";
import {
  checkpointOf,
  checkpointsFor,
  clipBlocked,
  sampling,
  withCheckpoint,
  withReferences,
} from "@/domain/recipe/clip";
import { asWritten } from "@/domain/recipe/compose";
import { H3 } from "@/domain/recipe/h3.fixture";
import { EMPTY, inUse, newPerson, phrase, type Recipe, type Reference } from "@/domain/recipe/recipe";
import { subjects, whose } from "@/domain/recipe/references";
import { animated, clipReused, referring, unanimated } from "@/domain/recipe/restore";
import { gist, pictured, script, spokenNames } from "@/domain/recipe/script";

const NONE = { lead: [], of: {} };
const ref = (use: Reference["use"], over: Partial<Reference> = {}): Reference => ({
  id: use,
  image: `${use}.png`,
  use,
  who: null,
  is: "",
  ...over,
});
const mia = { ...newPerson("Mia"), id: "mia", who: [phrase("in her thirties")] };
const jen = { ...newPerson("Jen"), id: "jen", look: [phrase("short black hair")] };
const clip = (
  refs: Reference[],
  over: Partial<Recipe> = {},
  video: Partial<Recipe["video"]> = {},
): Recipe => ({
  ...EMPTY,
  mode: "video",
  cast: [mia],
  ...over,
  video: { ...EMPTY.video, referenced: true, refs, ...video },
});
const fields = (r: Recipe) =>
  Object.fromEntries(
    script(r, NONE)
      .split("\n\n")
      .map((f) => [f.slice(0, f.indexOf(":")), f.slice(f.indexOf("\n") + 1)]),
  );

describe("a clip from references", () => {
  it("says what each image is for and shows it in the shot, in H3's six fields", () => {
    const r = clip(
      [ref("place", { is: "an old bookshop." }), ref("outfit", { is: "a navy cardigan" })],
      {
        cast: [{ ...mia, face: "f1", doing: [phrase("reading a book")] }],
        scene: { ...EMPTY.scene, style: [phrase("film photo")], shot: [phrase("medium shot")] },
      },
      {
        motion: [phrase("she turns a page")],
        speech: [phrase("Mia, softly: I know this one")],
        sound: [phrase("rain")],
      },
    );
    expect(script(r, NONE)).toBe(
      `subject_definitions:
<Subject 1> is the woman in <Picture 1>, in her thirties.
<Subject 2> is the place in <Picture 2>, an old bookshop.
<Subject 3> is the outfit in <Picture 3>, a navy cardigan.

summary:
[reference generation] The target video shows <Subject 1> in <Subject 2>. She turns a page.

retention_analysis:
<Subject 1> (appears in [Shot 1]): partially_preserved - the face, hair and build are retained; the clothes, pose and surroundings are new.
<Subject 2> (appears in [Shot 1]): fully_preserved - its layout, furnishings and colors are retained.
<Subject 3> (appears in [Shot 1]): fully_preserved - its cut, colors and materials are retained.

detailed_description:
Its look: film photo.
[Shot 1] <Subject 1>, a woman, in her thirties, wearing the outfit of <Subject 3>, reading a book. In <Subject 2>. Medium shot. She turns a page. <Subject 1> (S1), softly, says: <d>[English] I know this one</d>

overall_soundscape:
Rain.

non_diegetic_music:
N/A`,
    );
    expect(subjects(r, asWritten).pictures).toEqual([
      { face: "f1" },
      { image: "place.png" },
      { image: "outfit.png" },
    ]);
  });

  it("takes several images of one person as that one, and tells people apart", () => {
    const refs = [
      ref("person", { id: "a", who: "jen" }),
      ref("person", { id: "b", who: "jen", image: "2.png" }),
    ];
    const r = clip([...refs, ref("outfit", { who: "jen" })], { cast: [{ ...mia, face: "f1" }, jen] });
    const f = fields(r);
    expect(f.subject_definitions.split("\n")).toEqual([
      "<Subject 1> is the woman in <Picture 1>, in her thirties.",
      "<Subject 2> is the woman in <Picture 2> and <Picture 3>, short black hair.",
      "<Subject 3> is the outfit in <Picture 4>.",
    ]);
    expect(f.summary).toContain("shows <Subject 1> and <Subject 2>.");
    expect(f.detailed_description).toContain(
      "<Subject 2>, a woman with short black hair, wearing the outfit of <Subject 3>.",
    );
  });

  it("names people by their subject in what they do together and say", () => {
    const hug = { ...phrase("hugs them"), from: "mia", to: "jen" };
    const refs = [ref("person", { who: "mia" })];
    const r = clip(refs, { cast: [mia, { ...jen, gender: "man" }], together: [hug] });
    expect(fields(r).detailed_description).toContain("<Subject 1> hugs the man.");
    const said = (t: string) =>
      fields({ ...r, video: { ...r.video, speech: [phrase(t)] } })
        .detailed_description.split("S1)")[0]
        .slice(-13);
    for (const who of ["the woman: hi", "Mia: hi", "hi"]) expect(said(who)).toBe("<Subject 1> (");
    const alone = fields({
      ...r,
      cast: [mia],
      together: [],
      video: { ...r.video, speech: ["she: a", "the person, softly: b", "a voice: c"].map((t) => phrase(t)) },
    });
    expect(alone.detailed_description).toMatch(
      /<Subject 1> \(S1\) .*<Subject 1> \(S1\), softly, .*A voice \(S2\)/,
    );
    expect(said("the man: hi")).toMatch(/The man \($/);
    const listed = { ...r, video: { ...r.video, speech: [phrase("Mia: hi"), phrase("Jen: hi")] } };
    expect(spokenNames(listed)).toEqual(["Jen"]); // no image shows who that is
    expect(spokenNames({ ...listed, video: { ...listed.video, referenced: false } })).toEqual(["Mia", "Jen"]);
  });

  it("puts objects into the scene and a style before the shot", () => {
    const r = clip([ref("object", { is: "a brass telescope" }), ref("object", { id: "2" }), ref("style")]);
    const { detailed_description: d } = fields(r);
    expect(d).toMatch(/^The target video is in the style of <Subject 3>\.\n\[Shot 1\] /);
    expect(d).toContain("<Subject 1>, a brass telescope, is in the scene. <Subject 2> is in the scene.");
  });

  it("gives what belongs to somebody who left to the first person", () => {
    const x = ref("person", { who: "gone" });
    expect(whose(clip([x]), x).id).toBe("mia");
  });

  it("reads the rows of people and scene, and shows the library no labels", () => {
    const r = clip([ref("person")], {}, { start: "img", motion: [phrase("she waves", ["she nods"])] });
    expect(inUse(r)).toMatchObject({ picture: true, rows: true });
    expect(runCount(r)).toBe(2);
    expect(gist(r, NONE)).toBe("A woman, in her thirties. She waves.");
    const written = script({ ...r, video: { ...r.video, start: null } }, NONE);
    const byHand = gist({ ...r, video: { ...r.video, written } }, NONE);
    expect(byHand).toBe("a woman, in her thirties. She waves.");
  });

  it("checks a prompt written by hand for the images it is sent", () => {
    expect(pictured("<Picture 1> and <Picture 3>", 2)).toEqual({
      missing: ["<Picture 2>"],
      unknown: ["<Picture 3>"],
    });
  });
});

describe("whether it can be sent", () => {
  it("needs an image, no more than H3 takes, and all of them there", () => {
    expect(clipBlocked(clip([ref("person")]), H3, "none")).toBeNull();
    expect(clipBlocked(clip([]), H3, "none")).toContain("add a reference");
    expect(clipBlocked(clip([], { cast: [{ ...mia, face: "f" }] }), H3, "none")).toBeNull();
    expect(clipBlocked(clip([ref("person")]), H3, "gone")).toContain("reference was deleted");
    const ten = Array.from({ length: 10 }, (_, i) => ref("object", { id: `${i}` }));
    expect(clipBlocked(clip(ten), H3, "none")).toContain("at most 9");
    expect(clipBlocked(clip([ref("person")]), { ...H3, references: null }, "none")).toContain("no model");
    expect(clipBlocked(clip([ref("place")], { cast: [newPerson("Person 1")] }), H3, "none")).toContain(
      "phrase",
    );
  });
});

const words = EMPTY.video;
const files = (referenced: boolean) => checkpointsFor({ ...words, referenced }, H3).map((m) => m.file);
describe("its checkpoint", () => {
  it("is another than a clip from words has, each kept apart", () => {
    const v = withReferences(withCheckpoint(words, H3, "remix_h3_turbo.safetensors"), H3, true);
    expect(checkpointOf(v, H3)).toBe("h3_ref2va.safetensors");
    expect(sampling(v, H3)).toMatchObject({ unet: "h3_ref2va.safetensors", turbo: true, steps: 8 });
    const picked = withCheckpoint(v, H3, "h3_hybrid_turbo.safetensors");
    expect(checkpointOf(withReferences(picked, H3, false), H3)).toBe("remix_h3_turbo.safetensors");
    expect(checkpointOf(picked, H3)).toBe("h3_hybrid_turbo.safetensors");
  });
  it("is offered where it works", () => {
    expect(files(true)).toEqual(["h3_ref2va.safetensors", "h3_hybrid_turbo.safetensors"]);
    expect(files(false)).toEqual([
      "h3.safetensors",
      "remix_h3_turbo.safetensors",
      "h3_hybrid_turbo.safetensors",
    ]);
  });
  it("never gets a second turbo by switching", () => {
    const v = { ...words, turbo: true, refUnet: "h3_hybrid_turbo.safetensors" };
    expect(sampling(withReferences(v, H3, true), H3).turbo).toBe(false);
  });
});

describe("putting it in and taking it back", () => {
  it("adds an image once, of whoever nothing shows yet, then as a place", () => {
    const one = referring({ ...EMPTY, cast: [mia, jen] }, "a.png");
    const two = referring(referring(one, "b.png"), "b.png");
    expect(two.mode).toBe("video");
    expect(two.video.refs.map((x) => [x.image, x.use, x.who])).toEqual([
      ["a.png", "person", "mia"],
      ["b.png", "person", "jen"],
    ]);
    expect(referring(two, "c.png").video.refs[2]).toMatchObject({ use: "place", who: null });
  });
  it("starts from an image all the same when told to, and back", () => {
    const before = clip([ref("person")]);
    const now = animated(before, "img");
    expect(inUse(now).picture).toBe(false);
    expect(unanimated(now, before).video).toMatchObject({ referenced: true, start: null });
  });
  it("comes back with Reuse, people and scene included, and from storage only when whole", () => {
    const made = clip(
      [ref("person", { who: "mia", is: "with freckles" })],
      {},
      { refUnet: "x_h3_ref2v.gguf" },
    );
    const back = clipReused(EMPTY, { seed: 4, recipe: made, video: { seconds: 5 } } as Render);
    expect(back.cast[0].id).toBe("mia");
    expect(back.video).toMatchObject({ referenced: true, refs: made.video.refs, refUnet: "x_h3_ref2v.gguf" });
    const refs = [
      { image: "a" },
      { use: "person" },
      { image: "a", use: "nose" },
      3,
      { image: "a", use: "place" },
    ];
    expect(parseRecipe({ video: { refs } }).video.refs).toMatchObject([
      { image: "a", use: "place", who: null, is: "" },
    ]);
    expect(parseRecipe({}).video.referenced).toBe(false);
  });
});
