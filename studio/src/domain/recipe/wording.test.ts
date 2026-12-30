// The two wordings of a recipe: old ones to the letter, new ones with the look and framing first and others in words.
import { describe, expect, it } from "vitest";

import type { Render } from "@/domain/library/render";
import { NO_TRIGGERS } from "@/domain/looks/loras";
import { parseRecipe } from "@/domain/parse";
import { inPicture } from "@/domain/people/cast";
import { referenceAt, toPlace, unplaced } from "@/domain/people/face";
import { plan } from "@/domain/recipe/batch";
import { compose } from "@/domain/recipe/compose";
import { marking } from "@/domain/recipe/marked";
import { EMPTY, newPerson, phrase, type Person, type Recipe } from "@/domain/recipe/recipe";
import { clipReused } from "@/domain/recipe/restore";
import { script } from "@/domain/recipe/script";

const mia: Person = {
  ...newPerson("Mia"),
  id: "a",
  side: ["left"],
  who: [phrase("in her thirties"), phrase("athletic build")],
  look: [phrase("red hair"), phrase("freckles")],
  wear: [phrase("a green coat"), phrase("boots")],
  doing: [phrase("laughing")],
};
const tom: Person = {
  ...newPerson("Tom"),
  id: "b",
  gender: "man",
  who: [phrase("tall")],
  look: [],
  doing: [],
};
const now: Recipe = {
  ...EMPTY,
  cast: [mia],
  scene: {
    ...EMPTY.scene,
    where: [phrase("night bus")],
    shot: [phrase("waist-up shot"), phrase("cold ceiling light")],
    style: [phrase("candid lifestyle photo")],
    extra: [phrase("rain on the windows")],
  },
};
const others = (r: Recipe, ...ts: string[]): Recipe => ({
  ...r,
  scene: { ...r.scene, others: ts.map((t) => phrase(t)) },
});
const say = (r: Recipe) => compose(r, NO_TRIGGERS);
/** As a device holds a recipe from before: neither the mark nor the row is there. */
const stored = (r: Recipe) => {
  const { wording: _, scene, ...rest } = r;
  const { others: __, ...before } = scene;
  return JSON.parse(JSON.stringify({ ...rest, scene: before })) as Recipe;
};

/** What is said of somebody. */
const as = (who: string) => say({ ...now, cast: [{ ...mia, who: [phrase(who)] }] });
/** A clip made with a recipe. */
const clip = (recipe: Recipe) => ({ recipe: { ...recipe, mode: "video" }, seed: 1 }) as unknown as Render;

describe("a recipe from before", () => {
  const one =
    "A woman, in her thirties, athletic build with red hair and freckles, wearing a green coat and boots, laughing. " +
    "In a night bus. Waist-up shot, cold ceiling light. Candid lifestyle photo. Rain on the windows.";
  it("keeps its text to the letter, opened or sent again as it is kept", () => {
    expect(say(parseRecipe(stored(now)))).toBe(one);
    expect(say(stored(now))).toBe(one);
  });
  it("keeps it with two people", () =>
    expect(say(parseRecipe(stored({ ...now, cast: [mia, tom] })))).toBe(
      "A woman and a man. On the left, a woman, in her thirties, athletic build with red hair and freckles, wearing a " +
        "green coat and boots, laughing. A man, tall. In a night bus. Waist-up shot, cold ceiling light. " +
        "Candid lifestyle photo. Rain on the windows.",
    ));
  it("does not come to describe somebody it did not", () =>
    expect(
      inPicture(parseRecipe(stored({ ...now, cast: [mia, { ...newPerson("Ana"), face: "f" }] }))),
    ).toHaveLength(1));
  it("stays one when it is kept and opened again; an empty draft is a new one", () => {
    expect(parseRecipe(parseRecipe(stored(now))).wording).toBe(1);
    expect(parseRecipe(now).wording).toBe(2);
    expect(parseRecipe({}).wording).toBe(2);
    expect(parseRecipe(stored(EMPTY)).wording).toBe(2); // the draft a workspace keeps, with one empty person
  });
  it("is sent again as it is kept, though it has no row for others: a draft made big", () =>
    expect(plan(stored(now), NO_TRIGGERS).map((x) => x.prompt)).toEqual([one]));
  it("takes its wording along when a clip made of words is reused, and a new one its own", () => {
    expect(say(clipReused(EMPTY, clip(stored(now))))).toBe(one);
    expect(say(clipReused(parseRecipe(stored(now)), clip(now)))).toMatch(/^Candid lifestyle photo/);
  });
});

describe("the new wording", () => {
  it("begins with the look and the framing, and gives clothes a sentence", () =>
    expect(say(now)).toBe(
      "Candid lifestyle photo, waist-up shot, cold ceiling light. A woman in her thirties, athletic build with red hair " +
        "and freckles, laughing. She wears a green coat and boots. In a night bus. Rain on the windows.",
    ));
  it("tells of others after the people, and where the person stands among them", () =>
    expect(say(others(now, "two friends beside her", "a tired man asleep behind them"))).toContain(
      "On the left, a woman in her thirties, athletic build with red hair and freckles, laughing. She wears a green coat " +
        "and boots. Two friends beside her. A tired man asleep behind them. In a night bus.",
    ));
  it("counts nobody when there are others, as it would count wrong", () => {
    const two = { ...now, cast: [mia, tom] };
    expect(say(two)).toContain("A woman and a man.");
    expect(say(others(two, "a crowd"))).not.toContain("A woman and a man.");
  });
  it("says he, she or they as Who names them, not as an untouched switch does", () => {
    expect(as("an old man")).toContain(". He wears");
    expect(as("two women")).toContain(". They wear");
    expect(as("a tall girl")).toContain(". She wears");
  });
  it("needs nobody with a tab", () =>
    expect(say(others({ ...now, cast: [newPerson("Person 1")] }, "a few people wait"))).toBe(
      "Candid lifestyle photo, waist-up shot, cold ceiling light. A few people wait. In a night bus. Rain on the windows.",
    ));
  it("does not put a place in a place", () =>
    expect(say({ ...now, scene: { ...now.scene, where: [phrase("by a tall window")] } })).toContain(
      ". By a tall window.",
    ));
  it("nor when a reference shows the place", () => {
    const at = { ...now, scene: { ...now.scene, where: [phrase("against a brick wall")] } };
    const refs = [{ id: "r", image: "i", use: "place" as const, who: null, is: "" }];
    const r: Recipe = { ...at, mode: "video", video: { ...EMPTY.video, referenced: true, refs } };
    expect(script(r, NO_TRIGGERS)).toContain("In <Subject 1>, against a brick wall.");
  });
  it("shows a row with versions joined as it is sent", () => {
    const r = { ...now, cast: [{ ...mia, who: [phrase("in her thirties", ["in her fifties"])] }] };
    expect(compose(r, NO_TRIGGERS, marking)).toMatch(/A woman \S?in her thirties/);
  });
  it("opens a clip's shot with them", () =>
    expect(script({ ...now, mode: "video" }, NO_TRIGGERS)).toContain(
      "[Shot 1] Live-action, candid lifestyle video, waist-up shot",
    ));
});

describe("a line of speech among others", () => {
  it("is a stranger's when it says he, not the one person's", () => {
    const talk = { ...now, mode: "video" as const };
    const video = { ...EMPTY.video, referenced: true, speech: [phrase("he: Hello")] };
    const r = { ...talk, cast: [{ ...mia, face: "f" }], video };
    expect(script(r, NO_TRIGGERS)).toContain("<Subject 1> (S1) says");
    expect(script(others(r, "a man behind her"), NO_TRIGGERS)).toContain("He (S1) says");
  });
});

describe("whose face, among others", () => {
  const photo = { ...now, cast: [{ ...mia, face: "f" }] };
  const crowd = others(photo, "two friends");
  it("is told by the side, not by the largest face", () => {
    expect(toPlace(photo, true)).toBeUndefined();
    expect(toPlace(crowd, true)?.id).toBe("a");
    expect(referenceAt(others({ ...photo, cast: [...photo.cast, tom] }, "a crowd"))).toBeNull();
  });
  it("is asked for the face pass of one person too, and not when no pass runs", () => {
    expect(toPlace(crowd, false)).toBeUndefined();
    expect(toPlace({ ...crowd, facePass: 0.35 }, false)?.id).toBe("a");
  });
  it("keeps Generate waiting for a side, and one that is theirs alone", () => {
    const at = (...side: Person["side"]): Recipe => ({ ...crowd, cast: [{ ...mia, face: "f", side }] });
    expect(unplaced(at(), true)).toBe("pick a side for Mia");
    expect(unplaced(at("left"), true)).toBeNull();
    const two = { ...crowd, cast: [...at("left").cast, { ...tom, side: ["left" as const] }] };
    expect(unplaced(two, true)).toBe("give Mia a side of their own");
    expect(unplaced({ ...two, facePass: 0.35 }, false)).toContain("one person at most");
    expect(unplaced(two, false)).toBeNull(); // no photo goes on and no pass runs
    expect(unplaced({ ...photo, facePass: 0.35, cast: two.cast }, false)).toBeNull(); // nobody else there
  });
  it("counts somebody with a photo alone", () => {
    const bare = { ...now, cast: [{ ...newPerson("Ana"), id: "c", face: "f" }] };
    expect(inPicture(bare)).toHaveLength(1);
    expect(say(bare)).toContain("A woman.");
  });
});
