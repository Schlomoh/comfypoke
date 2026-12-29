import { expect, it } from "vitest";

import { db, renderTables } from "@/data/db/schema";
import { ownTables } from "@/data/db/workspaces";

it("a deleted render leaves nothing: its record, thumbnail, image and video are all in the list", () => {
  expect(renderTables.map((t) => t.name).toSorted()).toEqual(["images", "shots", "thumbs", "videos"]);
  expect(renderTables.every((t) => t.db === db)).toBe(true);
});

it("a deleted workspace leaves nothing: every table whose rows name their workspace is in the list", () => {
  const named = db.tables.filter(
    (t) => t.schema.idxByName.ws && !renderTables.some((r) => r.name === t.name),
  );
  expect(ownTables.map((t) => t.name).toSorted()).toEqual(named.map((t) => t.name).toSorted());
  expect(named.map((t) => t.name)).toContain("tokens");
});
