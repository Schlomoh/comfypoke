import { describe, expect, it } from "vitest";

import type { Render } from "@/domain/library/render";
import { NO_TRIGGERS } from "@/domain/looks/loras";
import { parseRecipe } from "@/domain/parse";
import { pickMove } from "@/domain/recipe/camera-move";
import { clipBlocked, endCut } from "@/domain/recipe/clip";
import { H3 } from "@/domain/recipe/h3.fixture";
import {
  EMPTY,
  endOf,
  endWaiting,
  newPerson,
  phrase,
  type Phrase,
  type LaterShot,
  type Recipe,
  type VideoSettings,
} from "@/domain/recipe/recipe";
import {
  animated,
  clipReused,
  ending,
  paired,
  turned,
  unended,
  unpaired,
  unturned,
} from "@/domain/recipe/restore";
import { gist, script } from "@/domain/recipe/script";
import { cutsOf } from "@/domain/recipe/shots";

const shot = (text: string, seconds = 3, view: string | null = null): LaterShot => ({
  id: text,
  text,
  seconds,
  view,
});
const clip = (v: Partial<VideoSettings>): Recipe => ({
  ...EMPTY,
  mode: "video",
  video: { ...EMPTY.video, motion: [phrase("she walks in")], seconds: 8, ...v },
});
const texts = (r: Recipe) => r.video.motion.map((p) => p.t);
const read = (r: Recipe) => script(r, NO_TRIGGERS).split("\n")[0];

describe("shots after the first", () => {
  it("are cuts at their time, in H3's words, after everything of the first", () => {
    const r = clip({
      speech: [phrase("she: Hello")],
      shots: [shot("she opens a letter", 3, "Face"), shot("rain falls.", 2)],
    });
    expect(read(r)).toBe(
      "integrated_multimodal_description: [Shot 1] She walks in. She (S1) says: <d>[English] Hello</d> " +
        "[Shot 2] At 00:03.000, the camera cuts to a close-up of the face. She opens a letter. " +
        "[Shot 3] At 00:06.000, the camera cuts to another view of the scene. Rain falls.",
    );
    expect(gist(r, NO_TRIGGERS)).toContain("She opens a letter. Rain falls.");
  });
  it("leave the first two seconds, however long they are", () => {
    expect(cutsOf(clip({ seconds: 5, shots: [shot("a", 5), shot("b", 5)] }).video)).toEqual([2, 3.5]);
    expect(cutsOf(clip({ seconds: 10, shots: [shot("a", 2)] }).video)).toEqual([8]);
  });
  it("name nobody, and keep whom a reference shows in every shot", () => {
    const mia = { ...newPerson("Mia"), id: "m", who: [phrase("tall")] };
    const words = { ...clip({ shots: [shot("Mia opens Miami's letter")] }), cast: [mia] };
    expect(read(words)).toContain("scene. The woman opens Miami's letter.");
    const refs = { ...clip({ referenced: true, shots: [shot("Mia waves")] }), cast: [{ ...mia, face: "f" }] };
    const all = script(refs, NO_TRIGGERS);
    expect(all).toContain("<Subject 1> (appears in [Shot 1], [Shot 2]): partially_preserved");
    expect(all).toContain("scene. <Subject 1> waves.");
  });
  it("say nothing while they are empty", () => {
    expect(read(clip({ shots: [shot(" ")] }))).not.toContain("[Shot 2]");
  });
  it("come back as they were stored, and an older recipe has none", () => {
    const r = clip({ start: "a", end: "b", shots: [shot("x", 4, "Wide")] });
    expect(parseRecipe(JSON.parse(JSON.stringify(r))).video).toEqual(r.video);
    expect(parseRecipe({ mode: "video", video: { start: "a" } }).video).toMatchObject({
      end: null,
      shots: [],
    });
    const { shots: _, end: __, ...old } = clip({}).video;
    expect(read({ ...clip({}), video: old as VideoSettings })).not.toContain("[Shot 2]"); // a stored clip, sent as it is
  });
});

describe("the image it ends on", () => {
  it("goes along beside a first frame only, and not with cuts or references", () => {
    expect(endOf(clip({ start: "a", end: "b" }).video)).toBe("b");
    expect(endOf(clip({ end: "b" }).video)).toBeNull();
    expect(endOf(clip({ start: "a", end: "b", referenced: true }).video)).toBeNull();
    expect(endOf(clip({ start: "a", end: "b", shots: [shot("x")] }).video)).toBeNull();
  });
  it("is where the shot arrives", () => {
    expect(read(clip({ start: "a", end: "b" }))).toContain("arrives at the scene shown in <Picture 2>.");
    expect(read(clip({ start: "a" }))).not.toContain("<Picture 2>");
  });
  it("was for another clip once Animate picks a new start", () => {
    expect(animated(clip({ start: "a", end: "b" }), "c").video).toMatchObject({ start: "c", end: null });
  });
  it("can be picked before the start, which it waits for", () => {
    const waiting = ending(clip({}), "b");
    expect(endWaiting(waiting.video)).toBe("b");
    expect(clipBlocked(waiting, H3, "none")).toContain("pick the image it starts from");
    const both = animated(waiting, "a");
    expect(both.video).toMatchObject({ start: "a", end: "b" });
    expect(endWaiting(both.video)).toBeNull();
    expect(clipBlocked(both, H3, "image")).toBeNull();
  });
  it("takes the cuts and what was written by hand out, and Undo brings them back", () => {
    const before = clip({ start: "a", shots: [shot("x")], written: "by hand", referenced: true });
    const after = ending(before, "b");
    expect(after.video).toMatchObject({ start: "a", end: "b", shots: [], written: null, referenced: false });
    expect(endOf(after.video)).toBe("b");
    expect(unended(after, before).video).toEqual(before.video);
  });
  it("undone brings a character's LoRA back as it was set by hand", () => {
    const set = { name: "mia_h3.safetensors", strength: 0.4, on: false, from: "mia" };
    const own = { name: "walk_h3.safetensors", strength: 0.7, on: true };
    const before = clip({ start: "a", referenced: true, loras: [set, own] });
    const after = ending(before, "b");
    const synced = { ...after, video: { ...after.video, loras: [{ ...own, strength: 0.9 }] } };
    expect(unended(synced, before).video.loras).toEqual([set, { ...own, strength: 0.9 }]);
  });
  it("undone leaves a start that was picked since", () => {
    const before = clip({ referenced: true, end: "old" });
    const since = animated(ending(before, "b"), "a");
    expect(unended(since, before).video).toMatchObject({ start: "a", end: "old", referenced: false });
  });
  it("left over in an old draft does not stop a clip that has cuts, or a deploy that cannot do it", () => {
    expect(endWaiting(clip({ end: "b", shots: [shot("x")] }).video)).toBeNull();
    expect(clipBlocked(clip({ end: "b" }), { ...H3, both_frames: undefined }, "none")).toBeNull();
  });
  it("turns round with the start, and back", () => {
    const r = clip({ start: "a", end: "b" });
    expect(turned(r).video).toMatchObject({ start: "b", end: "a" });
    expect(unturned(turned(r), r).video).toEqual(r.video);
    const since = ending(turned(r), "c");
    expect(unturned(since, r)).toBe(since);
  });
  it("loses its edges when it has another shape than the start", () => {
    const [tall, wide] = [
      { width: 896, height: 1152 },
      { width: 1152, height: 896 },
    ];
    expect(endCut(tall, wide)).toBe(true);
    expect(endCut(tall, { width: 448, height: 576 })).toBe(false);
    expect(endCut({ width: 1000, height: 1003 }, { width: 1000, height: 1003 })).toBe(false);
  });
  it("left over in a clip from words does not come back with Reuse", () => {
    const made = { recipe: clip({ end: "b" }), video: { seconds: 5 }, seed: 1 } as unknown as Render;
    expect(clipReused(clip({}), made).video.end).toBeNull();
    const pair = { ...made, recipe: clip({ start: "a", end: "b" }) };
    expect(clipReused(clip({}), pair).video.end).toBe("b");
  });
});

describe("a start and an end framed on one picture", () => {
  const move = { verb: "pushes in", size: "medium", speed: "normal" } as const;
  const ends = { start: "a", end: "b" };
  const before: Recipe = {
    ...clip({ referenced: true, start: "x", end: "y", shots: [shot("cut")], written: "by hand" }),
    mode: "image",
  };
  const made = paired(before, ends, { move, different: "she has turned " });
  const withLast = (change: Partial<Phrase>) => {
    const motion = made.video.motion.map((p) => (p.t.startsWith("by") ? { ...p, ...change } : p));
    return paired({ ...made, video: { ...made.video, motion } }, ends, {
      move,
      different: "she has turned",
    });
  };
  const pick = (r: Recipe) => ({
    ...r,
    video: { ...r.video, motion: pickMove(r.video.motion, "pans left") },
  });
  it("are the next clip's, with the move they show and what has changed by the end", () => {
    expect(made).toMatchObject({
      mode: "video",
      video: { ...ends, referenced: false, shots: [], written: null },
    });
    expect(texts(made)).toEqual(["she walks in", "the camera pushes in", "by the end, she has turned"]);
  });
  it("leave a move picked already, and say nothing twice", () => {
    const own = paired(clip({ motion: [phrase("the camera pans left")] }), ends, { move, different: "" });
    expect(texts(own)).toEqual(["the camera pans left"]);
    expect(texts(paired(made, ends, { move, different: "she has turned" }))).toEqual(texts(made));
  });
  it("take the place of what the pair before them said, but not of what was changed by hand", () => {
    const out = { move: { ...move, verb: "pulls out" }, different: "he smiles" };
    const next = paired(made, ends, out);
    expect(texts(next)).toEqual(["she walks in", "the camera pulls out", "by the end, he smiles"]);
    expect(texts(unpaired(next, made, next))).toEqual(texts(made));
    const own = made.video.motion.map((p) =>
      p.t.startsWith("by") ? { ...p, t: "she has turned at last" } : p,
    );
    const kept = paired({ ...made, video: { ...made.video, motion: own } }, ends, out);
    expect(texts(kept)).toEqual([
      "she walks in",
      "she has turned at last",
      "the camera pulls out",
      "by the end, he smiles",
    ]);
  });
  it("said again beside one changed by hand, are phrases of their own, and never the same twice", () => {
    const again = withLast({ t: "she has turned at last" }).video.motion;
    expect(new Set(again.map((p) => p.id)).size).toBe(4);
    expect(texts(withLast({ versions: ["by the end, she is gone"] }))).toHaveLength(3);
  });
  it("undone, leave the one move picked since", () => {
    const next = paired(made, ends, { move: { ...move, verb: "pulls out" }, different: "" });
    for (const back of [unturned(pick(turned(made)), made), unpaired(pick(next), made, next)])
      expect(texts(back)).toEqual(["she walks in", "the camera pans left", "by the end, she has turned"]);
  });
  it("turned round, go back the way they came, and Undo has them as they were", () => {
    const back = turned(made);
    expect(texts(back)).toEqual(["she walks in", "the camera pulls out"]);
    expect(texts(unturned(back, made))).toEqual(texts(made));
    const own = clip({ ...ends, motion: [phrase("the camera pushes in")] });
    expect(texts(turned(own))).toEqual(["the camera pushes in"]);
  });
  it("undone, bring all of it back but what was written since", () => {
    const later = { ...made, video: { ...made.video, motion: [...made.video.motion, phrase("she waves")] } };
    const back = unpaired(later, before, made);
    expect(back).toMatchObject({
      mode: "image",
      video: { start: "x", end: "y", referenced: true, written: "by hand", shots: [{ text: "cut" }] },
    });
    expect(texts(back)).toEqual(["she walks in", "she waves"]);
    const other = { ...made, video: { ...made.video, start: "z" } };
    expect(unpaired(other, before, made)).toBe(other);
  });
  it("wait for the images still being made", () => {
    expect(clipBlocked(made, H3, "coming")).toContain("being made");
  });
});
