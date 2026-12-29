import { describe, expect, it } from "vitest";

import { NO_TRIGGERS } from "@/domain/looks/loras";
import { parseRecipe } from "@/domain/parse";
import { frameOf, lookOf, LOOKS } from "@/domain/recipe/camera";
import { compose } from "@/domain/recipe/compose";
import { EMPTY, newPerson, phrase, type Recipe } from "@/domain/recipe/recipe";
import { instructions, placeSorted, readSorted } from "@/domain/recipe/sort";

const read = (idea: string, answer: object) => readSorted(`Sure!\n${JSON.stringify(answer)}`, idea);
const place = (r: Recipe, idea: string, answer: object) => {
  const sorted = read(idea, answer);
  if (!sorted) throw new Error("not read");
  return placeSorted(r, idea, sorted);
};
const ts = (ps: { t: string }[]) => ps.map((p) => p.t);

const BUS = "Mia laughs with two friends on a night bus, a tired man asleep behind them, filmed on a phone";
const SORTED = {
  people: [
    {
      name: "Mia",
      gender: "woman",
      who: [],
      wearing: ["a red leather jacket"],
      doing: ["laughs with two friends"],
    },
  ],
  others: ["a tired man asleep behind them"],
  where: "on a night bus",
  light: ["neon light"],
  seen: ["phone held by a friend"],
  extra: [],
};

describe("the model's answer", () => {
  it("is held against the idea: what it made up is left out", () => {
    const s = read(BUS, SORTED);
    expect(s?.people[0]).toMatchObject({ name: "Mia", wear: [], doing: ["laughs with two friends"] });
    expect(s?.scene).toMatchObject({ where: ["on a night bus"], shot: [] });
    expect(s?.missing).toEqual([]);
  });
  it("says what of the idea it lost", () => {
    const s = read("an old man sells oranges at a market", {
      people: [{ gender: "man", doing: ["holding a basket"] }],
      where: ["market"],
    });
    expect(s?.people).toEqual([]); // the basket is not in the idea, and nothing else was said of him
    expect(s?.missing).toEqual(["old", "sells", "oranges"]);
  });
  it("has a gender only when the idea says one", () => {
    expect(read("a baker at work", { people: [{ gender: "woman", who: ["baker"] }] })?.people[0].gender).toBe(
      "person",
    );
    expect(read("a girl reads", { people: [{ gender: "woman", doing: ["reads"] }] })?.people[0].gender).toBe(
      "woman",
    );
  });
  it("keeps spoken words to the letter, or not at all", () => {
    const idea = 'she turns and says "I missed this, you know"';
    expect(read(idea, { speech: ["the woman: I missed this, you know"] })?.clip.speech).toHaveLength(1);
    expect(read(idea, { motion: ["she turns"], speech: ["the woman: I missed you"] })?.clip.speech).toEqual(
      [],
    );
  });
  it("is refused when it is no answer", () => {
    expect(readSorted("I can't do that", BUS)).toBeNull();
    expect(readSorted('{"people": [', BUS)).toBeNull();
    expect(read(BUS, { where: ["a castle"] })).toBeNull();
  });
});

describe("placing it", () => {
  it("fills the rows, empties the box, and knows how it was taken from the words", () => {
    const r = place({ ...EMPTY, idea: BUS }, BUS, SORTED);
    expect(r.idea).toBe("");
    expect(r.cast).toHaveLength(1);
    expect(r.cast[0].name).toBe("Mia");
    expect(lookOf(r.scene)).toBe(LOOKS[0]);
    expect(compose(r, NO_TRIGGERS)).not.toMatch(/phone|jacket|neon/i);
    expect(compose(r, NO_TRIGGERS)).toContain("A tired man asleep behind them.");
  });
  it("does not take a phone in somebody's hand for how it was taken", () => {
    const idea = "a man talks on the phone";
    const r = place(EMPTY, idea, { people: [{ gender: "man", doing: ["talks on the phone"] }] });
    expect(lookOf(r.scene)).toBeUndefined();
  });
  it("picks the camera's choices by the idea's words", () => {
    const idea = "selfie of a woman, close-up from above";
    const r = place(EMPTY, idea, { people: [{ gender: "woman", who: ["woman"] }] });
    expect(r.scene.shot.map((p) => frameOf(p.t)?.label)).toEqual(["Selfie", "Face", "From above"]);
  });
  it("adds to what is there and changes none of it", () => {
    const mia = { ...newPerson("Mia"), gender: "woman" as const, doing: [phrase("laughing", ["crying"])] };
    const r = place({ ...EMPTY, cast: [mia] }, BUS, SORTED);
    expect(r.cast).toHaveLength(1);
    expect(r.cast[0].doing[0]).toBe(mia.doing[0]);
    expect(ts(r.cast[0].doing)).toEqual(["laughing", "laughs with two friends"]);
    expect(place(r, BUS, SORTED).cast[0].doing).toHaveLength(2); // the same again adds nothing
  });
  it("leaves the camera as it was picked, and lets the idea's words win over a look", () => {
    const set = {
      ...EMPTY,
      scene: { ...EMPTY.scene, shot: [phrase("first-person view"), phrase("back view")] },
    };
    const idea = "close-up of a woman from above, phone photo";
    const r = place(set, idea, { people: [{ gender: "woman", who: ["woman"] }] });
    expect(r.scene.shot.map((p) => frameOf(p.t)?.label ?? p.t)).toEqual([
      "Own eyes",
      "Behind",
      "Face",
      "Cut off",
      "All sharp",
      "flat available light",
    ]);
  });
  it("takes a name out of what its person does", () => {
    const r = place(EMPTY, BUS, { people: [{ name: "Mia", gender: "woman", doing: ["Mia laughs"] }] });
    expect(ts(r.cast[0].doing)).toEqual(["laughs"]);
  });
  it("gives each person a tab of their own, and whoever is past the last one a place in Others", () => {
    const idea = "a woman and a man dance";
    const two = {
      people: [
        { gender: "woman", doing: ["dance"] },
        { gender: "man", doing: ["dance"] },
      ],
    };
    expect(place(EMPTY, idea, two).cast.map((c) => c.gender)).toEqual(["woman", "man"]);
    const full = {
      ...EMPTY,
      cast: ["A", "B", "C", "D", "E"].map((n) => ({ ...newPerson(n), who: [phrase("x")] })),
    };
    expect(ts(place(full, idea, two).scene.others)).toEqual(["a woman, dance", "a man, dance"]);
  });
});

describe("an idea not sorted yet", () => {
  it("is sent as it is, after the look, and kept with the draft", () => {
    const r = {
      ...EMPTY,
      idea: "a dog runs on a beach",
      scene: { ...EMPTY.scene, style: [phrase("film photo")] },
    };
    expect(compose(r, NO_TRIGGERS)).toBe("Film photo. A dog runs on a beach.");
    expect(parseRecipe(JSON.parse(JSON.stringify(r))).idea).toBe(r.idea);
  });
});

it("tells the model who may be named, and of a clip's fields only for a clip", () => {
  expect(instructions([{ name: "Mia", gender: "woman" }], false)).toContain("Mia (woman)");
  expect(instructions([], false)).not.toContain("speech");
  expect(instructions([], true)).toContain("speech");
});
