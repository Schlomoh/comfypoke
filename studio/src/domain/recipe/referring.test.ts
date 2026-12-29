import { describe, expect, it } from "vitest";

import type { Render } from "@/domain/library/render";
import { parseRecipe } from "@/domain/parse";
import { putBack, replaceOwner } from "@/domain/people/cast";
import { checkpointOf, checkpointsFor, clipBlocked, sampling, withCheckpoint } from "@/domain/recipe/clip";
import { H3 } from "@/domain/recipe/h3.fixture";
import { EMPTY, inUse, withReferences, type Recipe } from "@/domain/recipe/recipe";
import { clip, jen, mia, ref } from "@/domain/recipe/references.fixture";
import {
  animated,
  clipReused,
  imageReused,
  referring,
  reused,
  unanimated,
  unreferred,
} from "@/domain/recipe/restore";

const words = EMPTY.video;
const files = (referenced: boolean) => checkpointsFor({ ...words, referenced }, H3).map((m) => m.file);
const whoIn = (r: Recipe) => r.video.refs.map((x) => x.who);
const describedAs = (r: Recipe, id: string, is: string) => ({
  ...r,
  video: { ...r.video, refs: r.video.refs.map((x) => (x.id === id ? { ...x, is } : x)) },
});
describe("its checkpoint", () => {
  it("is another than a clip from words has, each kept apart", () => {
    const v = withReferences(withCheckpoint(words, H3, "remix_h3_turbo.safetensors"), true);
    expect(checkpointOf(v, H3)).toBe("h3_ref2va.safetensors");
    expect(sampling(v, H3)).toMatchObject({ unet: "h3_ref2va.safetensors", turbo: true, steps: 8 });
    const picked = withCheckpoint(v, H3, "h3_hybrid_turbo.safetensors");
    expect(checkpointOf(withReferences(picked, false), H3)).toBe("remix_h3_turbo.safetensors");
    expect(checkpointOf(picked, H3)).toBe("h3_hybrid_turbo.safetensors");
  });
  it("is offered where it works", () => {
    expect(files(true)).toEqual(["h3_ref2va.safetensors", "h3_hybrid_turbo.safetensors"]);
    expect(files(false)).toEqual([
      "h3.safetensors",
      "remix_h3_turbo.safetensors",
      "h3_hybrid_turbo.safetensors",
    ]);
  });
  it("has to start a clip this way", () => {
    const r = clip([ref("place")], {}, { refUnet: "h3.safetensors" });
    expect(clipBlocked(r, H3, "none")).toContain("this way");
    const wordy = { ...r, video: { ...r.video, referenced: false, unet: "h3_ref2va.safetensors" } };
    expect(clipBlocked(wordy, H3, "none")).toContain("this way");
  });
  it("never gets a second turbo by switching", () => {
    const both = { turbo: true, unet: "remix_h3_turbo.safetensors", refUnet: "h3_hybrid_turbo.safetensors" };
    const on = { ...EMPTY, video: { ...words, ...both } };
    const inRefs = { ...on, video: { ...on.video, referenced: true } };
    for (const r of [
      referring(on, "a"),
      animated(inRefs, "a"),
      unanimated(on, inRefs),
      unreferred(inRefs, on, "a"),
    ])
      expect(sampling(r.video, H3).turbo).toBe(false);
    expect(animated(on, "a").video.turbo).toBe(true); // the checkpoint stays, and so does what was set for it
    const v = { ...words, turbo: true, refUnet: "h3_hybrid_turbo.safetensors" };
    expect(sampling(withReferences(v, true), H3).turbo).toBe(false);
  });
});

describe("putting it in and taking it back", () => {
  it("adds an image once, of whoever nothing shows yet, then as a place", () => {
    const one = referring({ ...EMPTY, cast: [mia, jen] }, "a.png");
    const two = referring(referring(one, "b.png"), "b.png");
    expect(two.mode).toBe("video");
    expect(two.video.refs.map((x) => [x.image, x.use, x.who])).toEqual([
      ["a.png", "person", "mia"],
      ["b.png", "person", "jen"],
    ]);
    expect(referring(two, "c.png").video.refs[2]).toMatchObject({ use: "place", who: null });
  });
  it("goes along with a saved character and asks again about anybody else", () => {
    const ann = { ...jen, id: "p1", savedId: "ann" };
    const now = clip([ref("person"), ref("outfit", { who: "p1" })], { cast: [mia, ann] });
    const other = { ...EMPTY, cast: [{ ...mia }, { ...ann, id: "p7" }] };
    expect(whoIn(imageReused(now, other))).toEqual([null, "p7"]); // the same id and name say nothing of who it is
    const still = { ...now, video: { ...now.video, referenced: false, start: "img" } };
    const reusedClip = clipReused(other, { seed: 1, recipe: still, video: { seconds: 5 } } as Render);
    expect(whoIn(reusedClip)).toEqual([null, "p7"]); // from an image, the people written now stay
    const bob = { ...ann, name: "Bob", savedId: "bob" };
    expect(whoIn(replaceOwner(now, "p1", bob))).toEqual(["mia", null]);
    expect(whoIn(replaceOwner(now, "p1", { ...ann, name: "Ann B." }))).toEqual(["mia", "p1"]);
  });
  it("takes back with Undo only what it did, and leaves what was changed since", () => {
    const before = clip([ref("person")], { cast: [mia] });
    const other = { ...EMPTY, cast: [{ ...mia, name: "Bob" }] };
    const added = imageReused(referring(before, "b.png", "new"), other);
    expect(unreferred(added, before, "new").video.refs).toMatchObject([{ id: "person", who: null }]);
    const again = referring(before, "person.png", "new"); // was there already
    expect(unreferred(again, before, "new").video.refs).toHaveLength(1);
    const since = [ref("outfit", { id: "since", image: "b.png" }), ref("place")]; // the same image again, and another
    const more = referring(before, "b.png", "new");
    const all = { ...more, video: { ...more.video, refs: [...more.video.refs, ...since] } };
    expect(unreferred(all, before, "new").video.refs.map((x) => x.id)).toEqual(["person", "since", "place"]);
    const bob = { ...mia, name: "Bob", savedId: "bob" };
    const now = describedAs(replaceOwner(before, "mia", bob), "person", "with freckles");
    expect(putBack(now, "mia", mia, before).video.refs).toMatchObject([{ who: "mia", is: "with freckles" }]);
    const two = clip([ref("person"), ref("outfit", { who: null })], { cast: [mia, jen] });
    const given = replaceOwner(two, "mia", bob);
    const [first, second] = given.video.refs;
    const toJen = { ...given, video: { ...given.video, refs: [{ ...first, who: "jen" }, second] } };
    expect(putBack(toJen, "mia", mia, two).video.refs.map((x) => x.who)).toEqual(["jen", null]);
    const scene = describedAs(before, "person", "new");
    expect(putBack(scene, "scene", before.scene, before).video.refs).toEqual(scene.video.refs);
  });
  it("is somebody's as soon as it is put to such a use", () => {
    const one = referring({ ...EMPTY, cast: [mia, jen] }, "a.png");
    expect(reused(one, ref("place"), "person").who).toBe("jen");
    expect(reused(one, ref("place"), "style").who).toBeNull();
    expect(reused(referring(one, "b.png"), ref("place"), "outfit").who).toBe("mia");
  });
  it("starts from an image all the same when told to, and back", () => {
    const before = clip([ref("person")]);
    const now = animated(before, "img");
    expect(inUse(now).picture).toBe(false);
    expect(unanimated(now, before).video).toMatchObject({ referenced: true, start: null });
  });
  it("comes back with Reuse, people and scene included, and from storage only when whole", () => {
    const made = clip(
      [ref("person", { who: "mia", is: "with freckles" })],
      {},
      { refUnet: "x_h3_ref2v.gguf" },
    );
    const back = clipReused(EMPTY, { seed: 4, recipe: made, video: { seconds: 5 } } as Render);
    expect(back.cast[0].id).toBe("mia");
    expect(back.video).toMatchObject({ referenced: true, refs: made.video.refs, refUnet: "x_h3_ref2v.gguf" });
    const byHand = { ...made, video: { ...made.video, written: "<Picture 1> waves" } };
    const others = { ...EMPTY, cast: [jen] };
    const hand = clipReused(others, { seed: 4, recipe: byHand, video: { seconds: 5 } } as Render);
    expect(hand.cast[0].id).toBe("mia"); // whose faces the images are
    const refs = [
      { image: "a" },
      { use: "person" },
      { image: "a", use: "nose" },
      3,
      { image: "a", use: "place" },
    ];
    expect(parseRecipe({ video: { refs } }).video.refs).toMatchObject([
      { image: "a", use: "place", who: null, is: "" },
    ]);
    expect(parseRecipe({}).video.referenced).toBe(false);
  });
});
