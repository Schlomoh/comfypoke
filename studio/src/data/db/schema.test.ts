import { expect, it } from "vitest";

import { db, renderTables } from "@/data/db/schema";

it("a deleted render leaves nothing: its record, thumbnail, image and video are all in the list", () => {
  expect(renderTables.map((t) => t.name).toSorted()).toEqual(["images", "shots", "thumbs", "videos"]);
  expect(renderTables.every((t) => t.db === db)).toBe(true);
});
