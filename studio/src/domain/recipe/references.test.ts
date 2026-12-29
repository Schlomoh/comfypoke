import { describe, expect, it } from "vitest";

import { runCount } from "@/domain/recipe/batch";
import { clipBlocked } from "@/domain/recipe/clip";
import { asWritten } from "@/domain/recipe/compose";
import { H3 } from "@/domain/recipe/h3.fixture";
import { EMPTY, inUse, newPerson, phrase, type Recipe } from "@/domain/recipe/recipe";
import { subjects, whose } from "@/domain/recipe/references";
import { clip, jen, mia, ref } from "@/domain/recipe/references.fixture";
import { gist, pictured, script, spokenNames } from "@/domain/recipe/script";

const NONE = { lead: [], of: {} };
const fields = (r: Recipe) =>
  Object.fromEntries(
    script(r, NONE)
      .split("\n\n")
      .map((f) => [f.slice(0, f.indexOf(":")), f.slice(f.indexOf("\n") + 1)]),
  );

describe("a clip from references", () => {
  it("says what each image is for and shows it in the shot, in H3's six fields", () => {
    const r = clip(
      [ref("place", { is: "an old bookshop." }), ref("outfit", { is: "a navy cardigan", who: "mia" })],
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
<Subject 2> is the outfit in <Picture 2>, a navy cardigan.
<Subject 3> is the place in <Picture 3>, an old bookshop.

summary:
[reference generation] The target video shows <Subject 1> in <Subject 3>. She turns a page.

retention_analysis:
<Subject 1> (appears in [Shot 1]): partially_preserved - the face, hair and build are retained; the clothes, pose and surroundings are new.
<Subject 2> (appears in [Shot 1]): fully_preserved - its cut, colors and materials are retained.
<Subject 3> (appears in [Shot 1]): fully_preserved - its layout, furnishings and colors are retained.

detailed_description:
Its look: film photo.
[Shot 1] Medium shot. <Subject 1>, a woman in her thirties, reading a book. She wears the outfit of <Subject 2>. In <Subject 3>. She turns a page. <Subject 1> (S1), softly, says: <d>[English] I know this one</d>

overall_soundscape:
Rain.

non_diegetic_music:
N/A`,
    );
    expect(subjects(r, asWritten).pictures).toEqual([
      { face: "f1" },
      { image: "outfit.png" },
      { image: "place.png" },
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
      "<Subject 2>, a woman with short black hair. She wears the outfit of <Subject 3>.",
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

  it("asks whose it is once that person has left", () => {
    const x = ref("person", { who: "gone" });
    expect(whose(clip([x]), x)).toBeUndefined();
    expect(clipBlocked(clip([x, ref("place")]), H3, "none")).toBe("say whose a reference is");
    expect(clipBlocked(clip([ref("outfit"), ref("place")]), H3, "none")).toBe("say whose a reference is");
  });

  it("mentions all it is sent: every piece of an outfit, and one place and one style from several images", () => {
    const more = { id: "x", image: "x.png" };
    const coat = [ref("outfit", { who: "mia", is: "a coat" }), ref("outfit", { ...more, who: "mia" })];
    const r = clip([ref("place"), ref("style"), ...coat, ref("style", more), ref("place", more)]);
    const f = fields(r);
    expect(f.subject_definitions.split("\n")).toEqual([
      "<Subject 1> is the outfit in <Picture 1>, a coat.",
      "<Subject 2> is the outfit in <Picture 2>.",
      "<Subject 3> is the place in <Picture 3> and <Picture 4>.",
      "<Subject 4> is the visual style in <Picture 5> and <Picture 6>.",
    ]);
    expect(f.detailed_description).toBe(
      "The target video is in the style of <Subject 4>.\n[Shot 1] A woman in her thirties. She wears the outfit of <Subject 1> and <Subject 2>. In <Subject 3>.",
    );
    const sent = subjects(r, asWritten).pictures.map((x) => "image" in x && x.image);
    expect(sent).toEqual(["outfit.png", "x.png", "place.png", "x.png", "style.png", "x.png"]);
  });

  it("reads the rows of people and scene, and shows the library no labels", () => {
    const r = clip([ref("person")], {}, { start: "img", motion: [phrase("she waves", ["she nods"])] });
    expect(inUse(r)).toMatchObject({ picture: true, rows: true });
    expect(runCount(r)).toBe(2);
    expect(gist(r, NONE)).toBe("A woman in her thirties. She waves.");
    const written = script({ ...r, video: { ...r.video, start: null } }, NONE);
    const byHand = gist({ ...r, video: { ...r.video, written } }, NONE);
    expect(byHand).toBe("a woman in her thirties. She waves.");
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
