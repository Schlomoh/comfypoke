import { describe, expect, it } from "vitest";

import { SHOT } from "@/domain/presets/scene";
import {
  compareFrame,
  comparingFrame,
  frameAsBefore,
  framesIn,
  oneFrame,
  lookOf,
  LOOKS,
  putLook,
  FRAME,
  frameOf,
  pickFrame,
  pickedIn,
} from "@/domain/recipe/camera";
import {
  compareMove,
  comparingMove,
  movesIn,
  oneMove,
  MOVES,
  moveLabel,
  moveOf,
  pickMove,
  sayMove,
  setMove,
} from "@/domain/recipe/camera-move";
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
  it("act on what is switched on, and leave alone what is off beside it", () => {
    const off = { ...phrase(waist.text, ["full body shot"]), on: false };
    const wide = distance.choices[5];
    for (const row of [
      [off, phrase(close.text)],
      [phrase(close.text), off],
    ]) {
      const at = row.indexOf(off);
      const next = pickFrame(row, distance, wide);
      expect(next[at]).toBe(off);
      expect(next[1 - at]).toMatchObject({ t: wide.text, on: true, versions: [] });
      expect(pickFrame(row, distance, close)).toEqual([off]);
    }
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

describe("comparing in a group", () => {
  const [face, full] = [distance.choices[1], distance.choices[4]];
  const row = compareFrame([phrase("rim light"), phrase(close.text)], distance, waist);
  it("adds a choice as a version of its phrase, and takes it out again", () => {
    expect(row[1]).toMatchObject({ t: close.text, versions: [waist.text] });
    expect(framesIn(row, distance)).toEqual([face, waist]);
    expect(comparingFrame(row, distance)).toBe(true);
    const back = compareFrame(row, distance, waist);
    expect(back[1]).toMatchObject({ t: close.text, versions: [] });
    expect(comparingFrame(back, distance)).toBe(false);
  });
  it("puts the next one first when the first is taken out, and the last takes the phrase along", () => {
    const one = compareFrame(row, distance, close);
    expect(one[1]).toMatchObject({ t: waist.text, versions: [] });
    expect(texts(compareFrame(one, distance, waist))).toEqual(["rim light"]);
    // one typed by hand stays, behind one the group knows
    const typed = [phrase(close.text, ["from the balcony", full.text])];
    expect(compareFrame(typed, distance, close)[0]).toMatchObject({
      t: full.text,
      versions: ["from the balcony"],
    });
  });
  it("switches a phrase on that was off, with what it compared", () => {
    const off = [{ ...phrase(close.text, [waist.text]), on: false }];
    expect(framesIn(off, distance)).toEqual([]);
    expect(compareFrame(off, distance, waist)[0]).toMatchObject({ on: true, versions: [waist.text] });
  });
  it("is one again, the first, in that group alone", () => {
    const both = [...row, phrase("at eye level", ["high angle"])];
    const one = oneFrame(both, distance);
    expect(one.map((p) => p.versions)).toEqual([[], [], ["high angle"]]);
    const off = { ...phrase(waist.text, [full.text]), on: false };
    expect(oneFrame([...row, off], distance)[2]).toBe(off);
  });
  it("makes phrases of one group that were both on versions of the first", () => {
    const two = [phrase(close.text), phrase("rim light"), phrase(full.text)];
    expect(framesIn(two, distance)).toEqual([face, full]);
    const all = compareFrame(two, distance, waist);
    expect(all.map((p) => [p.t, ...p.versions])).toEqual([
      [close.text, full.text, waist.text],
      ["rim light"],
    ]);
    expect(texts(compareFrame(two, distance, full))).toEqual([close.text, "rim light"]);
  });
  it("comes back as it was, whatever the group became since, and nothing else changes", () => {
    const two = [phrase(close.text, [waist.text]), phrase("back view"), phrase(full.text, ["wide shot"])];
    const one = oneFrame(two, distance);
    expect(texts(one)).toEqual([close.text, "back view"]);
    expect(framesIn(one, distance)).toEqual([face]);
    const back = [two[0], two[2], two[1]]; // together, where the first was
    expect(frameAsBefore(one, two, distance)).toEqual(back);
    const since = [...compareFrame(one, distance, waist), phrase("rim light")];
    expect(frameAsBefore(since, two, distance)).toEqual([...back, since[2]]);
    expect(frameAsBefore([two[1]], two, distance)).toEqual([two[1], two[0], two[2]]);
    const other = [phrase("extreme close-up"), two[1], phrase(waist.text)]; // others of the group, picked anew
    expect(frameAsBefore(other, two, distance)).toEqual(back);
  });
  it("goes by what is switched on, and by a phrase that is off only when nothing is", () => {
    const off = { ...phrase(waist.text, [full.text]), on: false };
    expect(comparingFrame([off], distance)).toBe(true);
    expect(comparingFrame([off, phrase(close.text)], distance)).toBe(false);
    expect(comparingFrame([phrase(close.text), phrase(full.text)], distance)).toBe(true);
  });
  it("is left alone by a look also in a second phrase, or switched off", () => {
    const [phone] = LOOKS;
    const second = [
      phrase("first-person view"),
      phrase("casual snapshot from a few steps away", ["seen in a mirror"]),
    ];
    const off = [{ ...phrase("first-person view", ["seen in a mirror"]), on: false }];
    for (const shot of [second, off]) {
      const on = putLook({ shot, style: [] }, phone);
      expect(on.shot.slice(0, shot.length)).toEqual(shot);
    }
  });
  it("is left alone by a look, put on and taken off", () => {
    const [phone] = LOOKS;
    const own = { shot: [phrase("first-person view", ["seen in a mirror"])], style: [] };
    const on = putLook(own, phone);
    expect(on.shot[0]).toEqual(own.shot[0]);
    const compared = { ...on, shot: compareFrame(on.shot, FRAME[3], FRAME[3].choices[0]) };
    const off = putLook(compared, phone);
    expect(off.shot.map((p) => [p.t, ...p.versions])).toEqual([
      ["first-person view", "seen in a mirror"],
      ["loosely framed, cut off by the edge of the picture", "centered composition"],
    ]);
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
  it("can be compared: the same size and speed for each, but for a still one", () => {
    let row = compareMove([phrase("the camera pushes in at slow speed")], "pans left");
    row = compareMove(row, "holds still");
    expect(row[0].versions).toEqual(["the camera pans left at slow speed", "the camera holds still"]);
    expect(movesIn(row).map((m) => m.verb)).toEqual(["pushes in", "pans left", "holds still"]);
    row = setMove(row, { speed: "fast" });
    expect([row[0].t, ...row[0].versions]).toEqual([
      "the camera pushes in at fast speed",
      "the camera pans left at fast speed",
      "the camera holds still",
    ]);
    expect(comparingMove(row)).toBe(true);
    expect(oneMove(row)[0].versions).toEqual([]);
    const same = [phrase("the camera pushes in at slow speed", ["the camera pushes in at fast speed"])];
    expect(setMove(same, { speed: "normal" })[0]).toMatchObject({ t: "the camera pushes in", versions: [] });
  });
});
