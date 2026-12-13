import { describe, expect, it } from "vitest";

import {
  byId,
  emptied,
  inStepOrder,
  moving,
  pathName,
  placed,
  tiles,
  tree,
  within,
  type Album,
} from "@/domain/library/albums";
import { applyFilter, inEffect, NO_FILTER } from "@/domain/library/library-filter";
import { recordOf } from "@/domain/library/record";
import type { Render } from "@/domain/library/render";

const r = (id: string, more: Partial<Render> = {}): Render => ({
  id,
  createdAt: id.charCodeAt(0),
  seconds: 1,
  prompt: "",
  negative: "",
  unet: "m",
  family: "krea2",
  width: 8,
  height: 8,
  steps: 8,
  cfg: 1,
  seed: 1,
  loras: [],
  ...more,
});
const a = (id: string, name: string, parent?: string): Album => ({ id, name, parent, createdAt: 0 });
const ids = (rs: Render[]) => rs.map((x) => x.id);

// Alice / Beach, Alice / City, and Bo at the top level
const list = [a("alice", "Alice"), a("beach", "Beach", "alice"), a("city", "City", "alice"), a("bo", "Bo")];

describe("albums", () => {
  it("steps through the albums inside one as their tiles show: each one's own albums first, side by side by name", () => {
    expect(inStepOrder(list, undefined)).toEqual(["beach", "city", "alice", "bo"]);
    expect(inStepOrder(list, "alice")).toEqual(["beach", "city"]);
    expect(inStepOrder(list, "beach")).toEqual([]);
    expect(inStepOrder([...list, a("deep", "Deep", "beach")], undefined)).toEqual([
      "deep",
      "beach",
      "city",
      "alice",
      "bo",
    ]);
  });

  it("names a path from the top level, and a deleted album as the top level", () => {
    const m = byId(list);
    expect(pathName(m, "beach")).toBe("Alice / Beach");
    expect(pathName(m, undefined)).toBe("Library");
    expect(placed(m, "gone")).toBeUndefined();
    expect(pathName(byId([a("x", "X", "x")]), "x")).toBe("X"); // a loop ends
  });

  it("lists the tree depth first by name, leaving out what is skipped and what is inside it", () => {
    expect(tree(list).map((t) => `${t.depth}${t.album.name}`)).toEqual(["0Alice", "1Beach", "1City", "0Bo"]);
    expect(tree(list, within(list, "alice")).map((t) => t.album.name)).toEqual(["Bo"]);
  });

  it("counts a tile's images at any depth, its newest as the cover", () => {
    const rs = [r("z", { album: "beach" }), r("y", { album: "alice" }), r("x", { album: "bo" }), r("w")];
    const top = tiles(list, rs, undefined);
    expect(top.map((t) => [t.album.name, t.count, t.cover?.id])).toEqual([
      ["Alice", 2, "z"],
      ["Bo", 1, "x"],
    ]);
  });

  it("moves an image with its whole stack", () => {
    const all = [
      r("a"),
      r("b", { source: "a", edit: { target: "", prompt: "" } }),
      r("c", { source: "b" }),
      r("d"),
    ];
    expect([...moving(all, ["b"])].toSorted()).toEqual(["a", "b", "c"]);
  });

  it("puts a new render in the album it was sent into, an upscale or edit in its source's", () => {
    const done = { id: "n", params: r("p"), seconds: 1, size: { width: 8, height: 8 } };
    const src = r("s", { album: "beach" });
    expect(recordOf(done, { album: "bo" }).album).toBe("bo");
    expect(
      recordOf(done, { album: "bo", upscaleOf: src, upscale: { megapixels: 2, prompt: "", denoise: 0.3 } })
        .album,
    ).toBe("beach");
    expect(recordOf(done, { editOf: src, edit: { target: "", prompt: "" } }).album).toBe("beach");
  });

  it("moves what a deleted album held up to its parent", () => {
    const rs = [r("p", { album: "alice" }), r("q", { album: "beach" })];
    const change = emptied(list, rs, "alice");
    expect(change.parent).toBeUndefined();
    expect(change.albums.map((x) => [x.id, x.parent])).toEqual([
      ["beach", undefined],
      ["city", undefined],
    ]);
    expect(change.images).toEqual(["p"]);
    expect(emptied(list, rs, "beach")).toMatchObject({ parent: "alice", albums: [], images: ["q"] });
  });
});

describe("library filter", () => {
  const all = [
    r("a", { characterName: "Ana" }),
    r("b", { album: "beach", best: true, characterName: "Ana" }),
    r("c", { album: "gone" }),
  ];

  it("shows one album's images, the top level holding those in none or in a deleted one", () => {
    expect(ids(applyFilter(all, NO_FILTER, list))).toEqual(["a", "c"]);
    expect(ids(applyFilter(all, { ...NO_FILTER, album: "beach" }, list))).toEqual(["b"]);
    expect(ids(applyFilter(all, { ...NO_FILTER, album: "alice" }, list))).toEqual([]); // not what is inside it
    expect(ids(applyFilter(all, { ...NO_FILTER, everywhere: true }, list))).toEqual(["a", "b", "c"]);
    expect(ids(applyFilter(all, { ...NO_FILTER, everywhere: true, best: true }, list))).toEqual(["b"]);
    expect(ids(applyFilter(all, { ...NO_FILTER, character: "Ana" }, list))).toEqual(["a"]);
  });

  it("drops a deleted album and a character no image has", () => {
    expect(inEffect({ ...NO_FILTER, album: "gone", character: "Cy" }, all, list)).toEqual(NO_FILTER);
  });
});
