// A clip set up from its start framed on a picture, and where its camera ends.
import { describe, expect, it } from "vitest";

import { pickMove, setMove } from "@/domain/recipe/camera-move";
import { EMPTY, phrase, type Phrase, type Recipe, type VideoSettings } from "@/domain/recipe/recipe";
import { animated, paired, turned, unanimated, unframed, unpaired, unturned } from "@/domain/recipe/restore";

const clip = (v: Partial<VideoSettings>): Recipe => ({
  ...EMPTY,
  mode: "video",
  video: { ...EMPTY.video, motion: [phrase("she walks in")], seconds: 8, ...v },
});
const withRow = (r: Recipe, motion: Phrase[]): Recipe => ({ ...r, video: { ...r.video, motion } });
const larger = (r: Recipe) => withRow(r, setMove(r.video.motion, { size: "large" }));
const texts = (r: Recipe) => r.video.motion.map((p) => p.t);
const pick = (r: Recipe) => ({
  ...r,
  video: { ...r.video, motion: pickMove(r.video.motion, "pans left") },
});
const move = { verb: "pushes in", size: "medium", speed: "normal" } as const;

describe("a start framed on a picture, and where its camera ends", () => {
  it("are its start alone when it need not land on the end: nothing is waited for, and cuts may stay", () => {
    const shots = [{ id: "cut", text: "cut", seconds: 3, view: null }];
    const cuts = clip({ start: "x", end: "y", shots, written: "by hand" });
    const free = paired(cuts, { start: "a", end: null }, { move, different: "she has turned" });
    expect(free.video).toMatchObject({ start: "a", end: null, shots, written: null });
    expect(texts(free)).toEqual(["she walks in", "the camera pushes in", "by the end, she has turned"]);
    expect(unpaired(free, cuts, free).video).toMatchObject({ start: "x", end: "y" });
    const waiting = clip({ end: "picked first" });
    expect(paired(waiting, { start: "a", end: null }, { move, different: "" }).video.end).toBe(
      "picked first",
    );
  });
  it("put the framed move in place of one picked before, which Undo brings back", () => {
    const own = clip({ motion: [phrase("she walks in"), phrase("the camera pans left")] });
    const framedTo = paired(own, { start: "a", end: null }, { move, different: "" });
    expect(texts(framedTo)).toEqual(["she walks in", "the camera pushes in"]);
    expect(texts(unpaired(framedTo, own, framedTo))).toEqual(texts(own));
    expect(texts(unpaired(pick(framedTo), own, framedTo))).toEqual(texts(own));
    const still = paired(own, { start: "a", end: null }, { move: null, different: "" });
    expect(texts(still)).toEqual(texts(own));
  });
  it("is framed anew for another image, and Undo of that has it back", () => {
    const own = clip({ start: "x" });
    const made = paired(own, { start: "a", end: null }, { move, different: "she has turned" });
    const other = animated(made, "b");
    expect(texts(other)).toEqual(["she walks in"]);
    expect(texts(unframed(made))).toEqual(["she walks in"]);
    expect(texts(unanimated(other, made))).toEqual(texts(made));
  });
  it("undone, brings back every move in its place, one switched off too", () => {
    const off = { ...phrase("the camera pans left"), on: false };
    const made = paired(clip({}), { start: "a", end: null }, { move, different: "" });
    const first = {
      ...made,
      video: { ...made.video, motion: [off, ...made.video.motion, phrase("she waves")] },
    };
    const again = { move: { ...move, verb: "pulls out" }, different: "" };
    const second = paired(first, { start: "c", end: null }, again);
    expect(unpaired(second, first, second).video.motion).toEqual(first.video.motion);
  });
  it("turned round, forgets what it went to", () => {
    const made = paired(
      clip({}),
      { start: "a", end: "b" },
      { move: { ...move, toward: "her hands" }, different: "" },
    );
    expect(texts(turned(made))).toEqual(["she walks in", "the camera pulls out"]);
  });
  const there = { ...move, toward: "her hands" };
  const wave = phrase("she waves");
  const start = { start: "a", end: null };
  const own = clip({ motion: [phrase("the camera pans left"), phrase("she walks in")] });
  it("is still what was framed in another size", () => {
    const made = paired(own, start, { move: there, different: "" });
    expect(texts(larger(made))).toContain("the camera pushes in with large amplitude toward her hands");
    expect(texts(animated(larger(made), "b"))).toEqual(["she walks in"]);
    expect(texts(turned(larger(made)))).toEqual([
      "she walks in",
      "the camera pulls out with large amplitude",
    ]);
    expect(texts(unpaired(larger(made), own, made))).toEqual(texts(own));
  });
  it("undone, keeps a move picked or changed since, in the place of the one before", () => {
    const made = paired(own, start, { move: null, different: "" });
    const tilted = withRow(made, pickMove(made.video.motion, "tilts up"));
    expect(texts(unpaired(tilted, own, made))).toEqual(["the camera tilts up", "she walks in"]);
    expect(texts(unpaired(larger(made), own, made))[0]).toBe("the camera pans left with large amplitude");
  });
  it("undone, keeps every move of a row that had several, as they were changed since", () => {
    const row = ["the camera pushes in", "she walks", "the camera tilts up"].map((t) => phrase(t));
    const several = clip({ motion: row });
    const made = animated(several, "b");
    const slow = withRow(made, setMove(made.video.motion, { speed: "slow" }));
    expect(texts(unanimated(slow, several))).toEqual(texts(slow));
    const more = withRow(made, [...made.video.motion, phrase("the camera pans left")]);
    expect(texts(unanimated(more, several))).toEqual(texts(more));
  });
  it("undone, keeps a phrase as it was changed since", () => {
    const made = paired(own, start, { move: there, different: "" });
    const now = made.video.motion.map((p) => (p.t === "she walks in" ? { ...p, t: "she runs in" } : p));
    expect(texts(unpaired(withRow(made, now), own, made))).toEqual(["the camera pans left", "she runs in"]);
  });
  it("comes back in its place when another image or the turn is undone, with what was written since", () => {
    const made = paired(own, { start: "a", end: "b" }, { move: there, different: "she sits" });
    const before = withRow(made, [...made.video.motion, wave]);
    const [other, back] = [animated(before, "c"), turned(before)];
    expect(unanimated(other, before).video.motion).toEqual(before.video.motion);
    expect(unturned(back, before).video.motion).toEqual(before.video.motion);
    const more = phrase("he nods");
    const since = withRow(back, [...back.video.motion.filter((p) => p !== wave), more]);
    const expected = [...before.video.motion.filter((p) => p !== wave), more];
    expect(unturned(since, before).video.motion).toEqual(expected);
  });
});
