import { describe, expect, it } from "vitest";

import { asIs, moveBetween, pairBlocked } from "@/domain/library/pair";

const size = { width: 1000, height: 1000 };
const at = (x: number, y: number, w: number, h = w) => ({ x, y, w, h });
const whole = at(0, 0, 1000);
const take = (box = whole, different = "", past = false) => ({ box, past, different, said: "a cat" });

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
