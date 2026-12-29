import { describe, expect, it } from "vitest";

import {
  doubts,
  familyOf,
  saving,
  progressSaid,
  share,
  siteOf,
  size,
  type Download,
  type Found,
} from "@/domain/looks/download";

const found = (base: string): Found => ({
  title: "x",
  base,
  files: [],
  triggers: [],
});
const file = (gb: number, family: string | null = null) => ({
  family,
  name: "x.safetensors",
  size: gb * 1e9,
  url: "",
  kind: "checkpoint" as const,
});
const catalog = { models: [], loras: [], families: [{ id: "krea2", label: "Krea 2", steps: 8, cfg: 1 }] };
const going: Download = {
  id: "1",
  name: "x",
  kind: "lora",
  state: "running",
  done: 0,
  total: 4e9,
  rate: 0,
  error: null,
};

describe("a model to download", () => {
  it("gets the token of its own site only", () => {
    expect(["https://civitai.com/models/1", "https://civitai.red/models/1"].map(siteOf)).toEqual([
      "civitai",
      "civitai",
    ]);
    expect(["https://huggingface.co/a/b", "a/b", ""].map(siteOf)).toEqual([
      "huggingface",
      "huggingface",
      null,
    ]);
    const inside = [
      "https://huggingface.co/u/r/blob/main/civitai.safetensors",
      "huggingface.co/a/b",
      "a/civitai.com",
    ];
    expect(inside.map(siteOf)).toEqual(Array(3).fill("huggingface"));
    expect(["civitai.com/models/1", "https://www.civitai.com/models/1"].map(siteOf)).toEqual([
      "civitai",
      "civitai",
    ]);
    for (const other of [
      "https://civitai.com.evil.example/models/1",
      "https://example.com/?civitai.com",
      "civitai.fans/lora",
      "https://civitai.com@evil.example/x",
      "x",
    ])
      expect(siteOf(other)).toBeNull();
  });
  it("says what speaks against it", () => {
    expect(doubts(found("MiniMax H3"), file(21, "h3"), "checkpoint", catalog)).toEqual([]);
    expect(doubts(found("Illustrious"), file(1), "lora", catalog)[0]).toMatch(
      /Illustrious.*Krea 2, MiniMax H3/,
    );
    expect(doubts(found(""), file(1), "lora", catalog)[0]).toContain("Nothing there says");
    expect(doubts(found("MiniMax H3"), file(66, "h3"), "checkpoint", catalog)).toEqual([
      "At 66.0 GB it may not fit the GPU.",
    ]);
  });
  it("is for H3 when the person says so, and not when they say it is not", () => {
    expect([familyOf(file(1, "h3"), true), familyOf(file(1, "krea2"), true)]).toEqual(["h3", "h3"]);
    expect([familyOf(file(1, "h3"), false), familyOf(file(1, "krea2"), false)]).toEqual([null, "krea2"]);
  });
  it("cannot be cancelled once it is being saved", () => {
    const all = { ...going, done: 4e9 };
    const states = [all, { ...all, state: "done" as const }, going, { ...going, total: 0 }].map(saving);
    expect(states).toEqual([true, false, false, false]);
  });
  it("says how far it is", () => {
    expect(progressSaid(going)).toBe("starting…");
    expect(progressSaid({ ...going, done: 1e9, rate: 2e8 })).toBe("1.0 GB of 4.0 GB · 200 MB/s · 15 s left");
    expect(progressSaid({ ...going, done: 4e9, rate: 1e7 })).toBe("saving…");
    expect(progressSaid({ ...going, done: 1e9, rate: 1e7 })).toContain("5 min left");
    expect(progressSaid({ ...going, total: 0, done: 5e6, rate: 1e6 })).toBe("5 MB · 1 MB/s");
    expect([
      share({ ...going, done: 1e9 }),
      share({ ...going, total: 0 }),
      share({ ...going, state: "done" }),
    ]).toEqual([0.25, 0, 1]);
    expect(size(10)).toBe("1 MB");
  });
});
