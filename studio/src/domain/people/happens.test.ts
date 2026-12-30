import { describe, expect, it } from "vitest";

import { happeningsIn } from "@/domain/people/happens";
import { phrase, withReferences } from "@/domain/recipe/recipe";
import { clip, jen, mia } from "@/domain/recipe/references.fixture";

const recipe = clip(
  [],
  {
    cast: [{ ...mia, doing: [phrase("laughing")] }, jen],
    together: [
      { ...phrase("waves at them"), from: "mia", to: "jen" },
      { ...phrase("hugs them"), from: "mia", to: "somebody who left" },
    ],
  },
  {
    motion: [phrase("the camera pushes in with small amplitude at slow speed"), phrase("the wind picks up")],
  },
);

describe("what happens in a clip", () => {
  it("is one list of what is done, together and by itself, and what moves, each with its place", () => {
    const all = happeningsIn(recipe);
    expect(all.map((h) => h.said)).toEqual(["Mia: laughing", "Mia waves at Jen", "the wind picks up"]);
    expect(all.map((h) => h.at)).toEqual([
      { key: "mia", row: "doing" },
      "together",
      { key: "clip", row: "motion" },
    ]);
  });
  it("is what moves alone from an image, as nothing else is sent", () => {
    const video = { ...withReferences(recipe.video, false), start: "a render" };
    expect(happeningsIn({ ...recipe, video }).map((h) => h.said)).toEqual(["the wind picks up"]);
  });
});
