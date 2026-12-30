import { describe, expect, it } from "vitest";

import { compareMove, moveLabel, moveOf, pickMove, sayMove, setMove } from "@/domain/recipe/camera-move";
import { phrase } from "@/domain/recipe/recipe";

describe("a move that goes somewhere", () => {
  const said = "the camera pushes in with small amplitude at slow speed toward her Hands";
  it("is known again as it was said", () => {
    expect(moveOf(said)).toEqual({ verb: "pushes in", size: "small", speed: "slow", toward: "her Hands" });
    expect(sayMove({ verb: "pushes in", size: "small", speed: "slow", toward: "her Hands" })).toBe(said);
    expect(moveLabel(said)).toBe("Push in, small, slow, to her Hands");
  });
  it("is not what somebody does", () => {
    for (const t of ["her as she stands up", "her, laughing", "her and she laughs"])
      expect(moveOf(`the camera pushes in toward ${t}`)).toBeNull();
    expect(moveOf("the camera pushes in toward her hands and face")?.toward).toBe("her hands and face");
  });
  it("keeps where it goes in another size, and loses it as another move", () => {
    const [other] = setMove([phrase(said)], { size: "large" });
    expect(other.t).toContain("large amplitude at slow speed toward her Hands");
    expect(pickMove([phrase(said)], "pulls out")[0].t).toBe(
      "the camera pulls out with small amplitude at slow speed",
    );
    expect(compareMove([phrase(said)], "pulls out")[0].versions[0]).not.toContain("toward");
  });
});
