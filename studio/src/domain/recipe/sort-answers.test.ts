// What the model really answers to, and what must come of it: groups given as one person, who took the picture, German.
import { describe, expect, it } from "vitest";

import { NO_TRIGGERS } from "@/domain/looks/loras";
import { compose } from "@/domain/recipe/compose";
import { EMPTY, newPerson, phrase, type Recipe } from "@/domain/recipe/recipe";
import { placeSorted, readSorted } from "@/domain/recipe/sort";

const read = (idea: string, answer: object) => readSorted(JSON.stringify(answer), idea);
const placed = (r: Recipe, idea: string, answer: object) => {
  const sorted = read(idea, answer);
  if (!sorted) throw new Error("not read");
  return placeSorted(r, idea, sorted);
};
const place = (r: Recipe, idea: string, answer: object) => placed(r, idea, answer).recipe;
const lost = (idea: string, answer: object) => placed(EMPTY, idea, answer).missing;
const ts = (ps: { t: string }[]) => ps.map((p) => p.t);

const who = (t: string, wording?: 2) =>
  compose(
    { ...EMPTY, wording, cast: [{ ...newPerson("Person 1"), gender: "woman", who: [phrase(t)] }] },
    NO_TRIGGERS,
  );

describe("a real answer", () => {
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
  it("does not say a couple twice when it is given as two people", () => {
    const two = { name: "a couple", gender: "person", doing: ["dancing"] };
    const r = place(EMPTY, "a couple dancing", { people: [two, two] });
    expect(compose(r, NO_TRIGGERS)).toBe("Two people. A person, dancing. A person, dancing.");
    expect(lost("a couple dancing", { people: [two, two] })).toEqual([]);
  });
  it.each([
    [{ doing: ["a couple dancing"] }, "A couple, dancing."],
    [{ who: ["a young couple"], doing: ["dancing"] }, "A young couple, dancing."],
    [{ who: ["couple"], doing: ["dancing"] }, "A couple, dancing."],
  ])("says a group once, whatever else repeats it: %o", (rest, prompt) => {
    const r = place(EMPTY, "a young couple dancing", { people: [{ name: "a couple", ...rest }] });
    expect(compose(r, NO_TRIGGERS)).toBe(prompt);
  });
  it("draws nobody who only took the picture", () => {
    const people = [
      { gender: "man", doing: ["dancing"] },
      { gender: "woman", doing: ["filmed by his wife"] },
    ];
    const idea = "a man dancing, filmed by his wife";
    expect(compose(place(EMPTY, idea, { people }), NO_TRIGGERS)).toBe("A man, dancing.");
    expect(lost(idea, { people })).toEqual(["wife"]);
  });
  it("leaves the words of old recipes and of one person alone", () => {
    expect(who("three female friends")).toBe("A three female friends."); // as it was before
    expect(who("a children's book author", 2)).toBe("A woman, a children's book author.");
  });
  it.each(["a young couple", "the couple", "four friends", "two old friends", "ein Paar", "zwei Frauen"])(
    "says %s as it is",
    (name) => {
      const r = place(EMPTY, `${name} tanzt`, { people: [{ name, gender: "woman", doing: ["tanzt"] }] });
      expect(compose(r, NO_TRIGGERS).toLowerCase()).toBe(`${name.toLowerCase()}, tanzt.`);
    },
  );
  it.each([
    ["photo taken by the husband", []],
    ["von einem Touristen fotografiert", []],
    ["Foto von einem alten Freund aufgenommen", []],
    ["hält ein Foto von ihrer Mutter", ["hält ein Foto von ihrer Mutter"]],
    ["photo taken by a friend's pool", ["photo taken by a friend's pool"]],
    ["taken by a friend from a low angle in warm light", ["from a low angle in warm light"]],
    ["shot by a window with soft light", ["shot by a window with soft light"]],
    ["von einem Balkon aufgenommen", ["von einem Balkon aufgenommen"]],
    ["hugged by a friend", ["hugged by a friend"]],
  ])("cuts out who took it and keeps the rest: %s", (said, kept) => {
    const sorted = read(said, { people: [{ gender: "person", doing: [said] }], others: [said] });
    expect(sorted?.scene.others ?? []).toEqual(kept);
    expect(sorted?.people[0]?.doing ?? []).toEqual(kept);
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
});
