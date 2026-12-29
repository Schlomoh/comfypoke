import { describe, expect, it } from "vitest";

import { SHOT } from "@/domain/presets/scene";
import {
  lookOf,
  LOOKS,
  putLook,
  FRAME,
  frameOf,
  MOVES,
  moveLabel,
  moveOf,
  pickFrame,
  pickedIn,
  pickMove,
  sayMove,
  setMove,
} from "@/domain/recipe/camera";
import { phrase, type Phrase } from "@/domain/recipe/recipe";

const [, distance, angle] = FRAME;
const [close, waist] = [distance.choices[1], distance.choices[2]];
const texts = (ps: Phrase[]) => ps.map((p) => p.t);

describe("the camera's choices", () => {
  it("are phrases of the row: one a group, in its place, and gone on a second tap", () => {
    const light = phrase("soft window light");
    let row = pickFrame([light], distance, waist);
    row = pickFrame(row, angle, angle.choices[0]);
    row = pickFrame(row, distance, close);
    expect(texts(row)).toEqual([light.t, close.text, "at eye level"]);
    expect(pickedIn(row, distance)).toBe(close);
    expect(texts(pickFrame(row, distance, close))).toEqual([light.t, "at eye level"]);
  });
  it("know a built-in preset that says the same, and take its place with every other of its group", () => {
    const row = [phrase("tight portrait"), phrase("rim light"), phrase("Full body shot")];
    expect(pickedIn(row, distance)).toBe(close);
    expect(texts(pickFrame(row, distance, waist))).toEqual([waist.text, "rim light"]);
  });
  it("keep versions, and switch a phrase on that was off", () => {
    const p = { ...phrase(close.text, [waist.text, "wide shot"]), on: false };
    expect(pickedIn([p], distance)).toBeUndefined();
    expect(pickFrame([p], distance, close)[0]).toMatchObject({ on: true, t: close.text });
    expect(pickFrame([p], distance, waist)[0]).toMatchObject({ t: waist.text, versions: ["wide shot"] });
  });
  it("leave the light to its row", () => {
    const lights = SHOT.filter((g) => g.name === "Light" || g.name === "Time").flatMap((g) => g.items);
    expect(lights.filter((t) => frameOf(t))).toEqual([]);
  });
  it("never name what would be drawn: a phone, a camera, a photographer", () => {
    const said = FRAME.flatMap((g) => g.choices.map((c) => c.text)).join(" ");
    expect(said).not.toMatch(/phone|camera|photograph|lens|held by/i);
  });
  it("are each told apart from the others", () => {
    for (const g of FRAME) for (const c of g.choices) expect(frameOf(c.text)).toBe(c);
  });
});

describe("a look", () => {
  const [phone, flash, , film] = LOOKS;
  const own = { shot: [phrase("rim light"), phrase("back view")], style: [phrase("muted pastel grade")] };
  it("puts its frame, light and style on beside what is written, and takes only them off", () => {
    const on = putLook(own, phone);
    expect(lookOf(on)).toBe(phone);
    expect(texts(on.shot)).toEqual(expect.arrayContaining(["rim light", "back view"]));
    expect(on.shot.filter((p) => frameOf(p.t)).length).toBe(4);
    const off = putLook(on, phone);
    expect([texts(off.shot), texts(off.style)]).toEqual([texts(own.shot), texts(own.style)]);
  });
  it("leaves the light of a scene at night to the scene, on Phone", () => {
    const night = { shot: [phrase("late at night")], style: [] };
    const on = putLook(night, phone);
    expect(texts(on.shot.filter((p) => !frameOf(p.t)))).toEqual(["late at night"]);
    // put on by an earlier release, with its light
    const older = { ...on, shot: [...on.shot, phrase("flat available light")] };
    expect(texts(putLook(older, phone).shot)).toEqual(["late at night"]);
  });
  it("takes its light off with it, or as another takes its place", () => {
    const on = putLook(own, flash);
    expect(texts(on.shot)).toContain("hard direct flash");
    expect(texts(putLook(on, flash).shot)).toEqual(texts(own.shot));
    expect(texts(putLook(on, film).shot)).not.toContain("hard direct flash");
  });
  it("gives way to another", () => {
    const next = putLook(putLook(own, phone), film);
    expect(lookOf(next)).toBe(film);
    expect(texts(next.shot)).toEqual(["rim light", "back view", "soft, blurred background"]);
    expect(next.style).toHaveLength(2);
  });
  it("names choices that are there, and nothing that would be drawn", () => {
    const labels = FRAME.flatMap((g) => g.choices.map((c) => c.label));
    for (const l of LOOKS) {
      expect(labels).toEqual(expect.arrayContaining([...l.frame]));
      expect(`${l.style} ${l.light}`).not.toMatch(/phone|camera/i);
    }
  });
});

describe("how it moves", () => {
  it("is said and read back in H3's words", () => {
    for (const { verb } of MOVES)
      for (const size of ["small", "medium"] as const) {
        const m = { verb, size, speed: "fast" as const };
        expect(moveOf(sayMove(m))).toEqual(m);
      }
    expect(moveOf("the person walks toward the camera")).toBeNull();
    expect(moveLabel("the camera pushes in slowly")).toBe("Push in, slow");
  });
  it("is one move, whose size and speed go along to the next, but not to a still one", () => {
    let row = pickMove([phrase("she laughs"), phrase("the camera pushes in slowly")], "pans left");
    row = setMove(row, { size: "large" });
    expect(texts(row)).toEqual(["she laughs", "the camera pans left with large amplitude at slow speed"]);
    expect(texts(pickMove(row, "holds still"))[1]).toBe("the camera holds still");
    expect(texts(pickMove(row, "pans left"))).toEqual(["she laughs"]);
    expect(setMove([phrase("she laughs")], { size: "large" })).toHaveLength(1);
  });
});
