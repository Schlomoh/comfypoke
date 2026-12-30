import { describe, expect, it } from "vitest";

import { asIs, framesBlocked, moveBetween, moveTo, moveToward, pairBlocked } from "@/domain/library/pair";
import { moveOf, sayMove } from "@/domain/recipe/camera-move";

const size = { width: 1000, height: 1000 };
const at = (x: number, y: number, w: number, h = w) => ({ x, y, w, h });
const whole = at(0, 0, 1000);
const take = (box = whole, different = "", past = false) => ({ box, past, different, said: "a cat" });

const to = (end: ReturnType<typeof at>, there = "") => moveTo({ start: whole, end }, there);

describe("the move two frames show", () => {
  it("is closer or farther first, as far as the frames differ", () => {
    expect(moveBetween({ start: whole, end: at(100, 100, 800) })).toMatchObject({
      verb: "pushes in",
      size: "small",
    });
    expect(moveBetween({ start: whole, end: at(0, 0, 500) })).toMatchObject({
      verb: "pushes in",
      size: "medium",
    });
    expect(moveBetween({ start: at(400, 400, 300), end: whole })).toMatchObject({
      verb: "pulls out",
      size: "large",
    });
  });
  it("is across when they are about as large", () => {
    const start = at(300, 300, 400);
    const verb = (x: number, y: number) => moveBetween({ start, end: at(x, y, 400) })?.verb;
    expect([verb(500, 320), verb(100, 320), verb(310, 500), verb(310, 100)]).toEqual([
      "pans right",
      "pans left",
      "tilts down",
      "tilts up",
    ]);
    expect(verb(305, 300)).toBeUndefined();
  });
});

describe("where the camera ends", () => {
  it("is said of the picture, unless it is its middle", () => {
    expect(to(at(600, 0, 400))?.toward).toBe("the upper right of the picture");
    expect(to(at(300, 600, 400))?.toward).toBe("the lower part of the picture");
    expect(to(at(0, 300, 400))?.toward).toBe("the left of the picture");
    expect(to(at(300, 300, 400))).not.toHaveProperty("toward");
  });
  it("is what the person says is there", () => {
    expect(to(at(600, 0, 400), " her hands. ")?.toward).toBe("her hands");
    expect(to(at(600, 0, 400), "her, as she stands up")?.toward).toBe("her");
    expect(moveTo({ start: at(300, 300, 400), end: at(500, 300, 400) }, "the door")?.toward).toBe("the door");
  });
  it("is a plain push in toward what is said, with no second frame set", () => {
    expect(moveToward("her hands.")).toMatchObject({ verb: "pushes in", toward: "her hands" });
    for (const t of ["", " ", "as she laughs"]) expect(moveToward(t)).toBeNull();
    for (const t of ["the as-new car", "the before-and-after mirror", "the 1.5 liter bottle"]) {
      expect(moveToward(`${t}, on the left`)?.toward).toBe(t);
      expect(moveOf(`the camera pushes in toward ${t}`)?.toward).toBe(t);
    }
    const long = moveToward(`the ${"very ".repeat(20)}old door`);
    expect(long?.toward).toMatch(/ very$/);
    for (const m of [moveToward("her hands, holding a cup"), moveToward("her face as she smiles"), long])
      expect(m && moveOf(sayMove(m))).toEqual(m);
    expect(moveToward("her hands, holding a cup")?.toward).toBe("her hands");
  });
  it("is nothing to go toward when it opens up, or stays", () => {
    expect(moveTo({ start: at(600, 0, 400), end: whole }, "the street")).not.toHaveProperty("toward");
    expect(moveTo({ start: whole, end: whole }, "her hands")).toBeNull();
  });
  it("may be a frame no picture could be cut from, but has to say something", () => {
    const blocked = (
      start: ReturnType<typeof take>,
      end: ReturnType<typeof take>,
      move = moveToward("her"),
    ) => framesBlocked({ start, end }, size, move);
    expect(blocked(take(), take(at(0, 0, 100)))).toBeNull();
    expect(blocked(take(), take(at(0, 0, 100)), null)).toContain("where the camera ends");
    expect(blocked(take(at(0, 0, 500)), take(), null)).toBeNull();
    expect(blocked(take(), take(whole, "asleep"), null)).toBeNull();
    expect(blocked(take(at(0, 0, 100)), take())).toMatch(/^Start: /);
  });
});

describe("a pair", () => {
  it("may have the picture itself for one of the two, not for both", () => {
    expect(asIs(take(), size)).toBe(true);
    expect(asIs(take(whole, "asleep"), size)).toBe(false);
    expect(asIs(take(whole, "", true), size)).toBe(false);
    expect(pairBlocked({ start: take(), end: take(at(0, 0, 500)) }, size)).toBeNull();
    expect(pairBlocked({ start: take(), end: take() }, size)).toContain("the same");
    expect(pairBlocked({ start: take(), end: take(whole, "asleep") }, size)).toBeNull();
  });
  it("says which of the two cannot be made", () => {
    expect(pairBlocked({ start: take(at(0, 0, 100)), end: take() }, size)).toMatch(/^Start: .*too small/);
    expect(pairBlocked({ start: take(), end: take(at(0, 0, 100)) }, size)).toMatch(/^End: .*too small/);
  });
});
