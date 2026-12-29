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
  return placeSorted(r, idea, sorted).recipe;
};
const lost = (idea: string, answer: object) => {
  const sorted = read(idea, answer);
  return sorted && placeSorted(EMPTY, idea, sorted).missing;
};
const ts = (ps: { t: string }[]) => ps.map((p) => p.t);

/** What of the camera an idea of a woman picks. */
const shot = (idea: string) =>
  place(EMPTY, idea, { people: [{ gender: "woman", who: ["woman"] }] }).scene.shot.map(
    (p) => frameOf(p.t)?.label,
  );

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
    expect(lost(BUS, SORTED)).toEqual([]);
  });
  it("says what of the idea it lost, and still shows whom it was about", () => {
    const idea = "an old man sells oranges at a market";
    const answer = { people: [{ gender: "man", doing: ["holding a basket"] }], where: ["market"] };
    expect(read(idea, answer)?.people).toMatchObject([{ gender: "man", who: ["man"], doing: [] }]);
    expect(lost(idea, answer)).toEqual(["old", "sells", "oranges"]);
  });
  it("misses a wife, a son, a number and a no", () => {
    const fishes = { people: [{ gender: "man", doing: ["fishes"] }], where: ["at a lake"] };
    expect(lost("a man fishes with his son and wife at a lake", fishes)).toEqual(["son", "wife"]);
    const dogs = { people: [{ gender: "woman", who: ["years old"], doing: ["with dogs"] }] };
    expect(lost("a woman, 70 years old, with 3 dogs", dogs)).toEqual(["70", "3"]);
    const idea = "a woman with no makeup and no shoes, in LA";
    const s = read(idea, {
      people: [{ gender: "woman", look: ["makeup"], wearing: ["no shoes"] }],
      where: ["in LA"],
    });
    expect(s?.people[0]).toMatchObject({ look: [], wear: ["no shoes"] });
    expect(s?.scene.where).toEqual(["in LA"]);
  });
  it("knows whom it was told of: their whole name, and their gender", () => {
    const names = [{ name: "Mia Rose", gender: "woman" as const }];
    const s = readSorted(
      '{"people":[{"name":"Mia Rose","gender":"person","doing":["Mia Rose drinks coffee"]}]}',
      "Mia Rose drinks coffee",
      names,
    );
    expect(s?.people[0]).toMatchObject({ name: "Mia Rose", gender: "woman", doing: ["drinks coffee"] });
  });
  it("reads German", () => {
    const idea = "zwei Frauen lachen im Zug, mit dem Handy gefilmt, von oben";
    const one = { gender: "woman", doing: ["lachen"] };
    const answer = { people: [one, one], where: ["im Zug"], seen: ["mit dem Handy gefilmt", "von oben"] };
    const r = place(EMPTY, idea, answer);
    expect(r.cast.map((c) => c.gender)).toEqual(["woman", "woman"]);
    expect(lookOf(r.scene)).toBe(LOOKS[0]);
    expect(ts(r.scene.shot)).toContain("high angle");
    expect(compose(r, NO_TRIGGERS)).not.toContain("Handy");
    expect(lost(idea, answer)).toEqual([]);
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
  it("keeps a man on his phone in a photo of him", () => {
    const idea = "photo of a man on his phone in a cafe";
    const r = place(EMPTY, idea, {
      people: [{ gender: "man", doing: ["on his phone"] }],
      where: ["in a cafe"],
    });
    expect(lookOf(r.scene)).toBeUndefined();
    expect(ts(r.cast[0].doing)).toEqual(["on his phone"]);
  });
  it("does not take light from above or a hug from behind for where it is seen from", () => {
    expect(shot("a man hugs a woman from behind")).toEqual([]);
    expect(shot("a woman, warm light from above falls on her")).toEqual([]);
    expect(shot("a woman under overhead lights, her head tilted")).toEqual([]);
    expect(shot("a woman seen from behind")).toEqual(["Behind"]);
    expect(shot("mirror selfie of a woman")).toEqual(["Mirror"]);
  });
  it("changes no phrase of the camera or the light that is there", () => {
    const off = { ...phrase("overhead shot", ["low angle"]), on: false };
    const flash = phrase("hard direct flash", ["candlelight"]);
    const set = { ...EMPTY, scene: { ...EMPTY.scene, shot: [off, flash] } };
    const idea = "a woman, view from above, phone photo with flash";
    const answer = { people: [{ gender: "woman", who: ["woman"] }] };
    const r = place(set, idea, answer);
    expect(r.scene.shot.slice(0, 2)).toEqual([off, flash]);
    const sorted = read(idea, answer);
    expect(sorted && placeSorted(set, idea, sorted).missing).toEqual(["view", "above"]);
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
  // as the model answered on 2026-12-29
  it("keeps a couple it was given as one person of that name", () => {
    const idea = "a couple dancing at a wedding, guests clapping around them, phone photo with flash";
    const answer = {
      people: [{ name: "a couple", gender: "two friends dancing", doing: ["dancing"] }],
      others: ["guests clapping around them"],
      where: ["at a wedding"],
      seen: ["phone photo with flash"],
    };
    const r = place(EMPTY, idea, answer);
    expect(r.cast.map((c) => [c.name, ts(c.who)])).toEqual([["Person 1", ["a couple"]]]);
    expect(compose(r, NO_TRIGGERS)).toContain(" A couple, dancing. Guests clapping");
    expect(lost(idea, answer)).toEqual([]);
  });
  it("leaves out who took the picture, and says so", () => {
    const idea = "an old man sells oranges, photo taken by a tourist, taken by the window";
    const answer = {
      people: [{ gender: "man", who: ["old"], doing: ["sells oranges"] }],
      seen: ["photo taken by a tourist", "taken by the window"],
    };
    expect(ts(place(EMPTY, idea, answer).scene.shot)).toEqual(["taken by the window"]);
    expect(lost(idea, answer)).toEqual(["tourist"]);
  });
  it("puts no English in front of a German place", () => {
    const r = place(EMPTY, "eine Frau lacht im Zug", {
      people: [{ gender: "woman", doing: ["lacht"] }],
      where: ["im Zug"],
    });
    expect(compose(r, NO_TRIGGERS)).toMatch(/ Im Zug\.$/);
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
