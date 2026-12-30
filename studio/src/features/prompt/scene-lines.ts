// The scene's rows as lines, for the Scene tab and a clip's Place & look.
import { useAtomValue } from "jotai";

import { frameOf } from "@/domain/recipe/camera";
import type { Phrase } from "@/domain/recipe/recipe";
import { SCENE_ROWS, type RowId } from "@/domain/recipe/rows";
import type { Line } from "@/features/prompt/rows";
import { recipeAtom } from "@/state/studio";

/** The camera's phrases of Shot are its sheet's, by their short names; the rest of the row stays in the row's own. */
export const isFrame = (p: Phrase) => !!frameOf(p.t);

/** The scene's rows but for the camera. */
export function useSceneLines(onOpen: (row: RowId, shown?: string) => void): Line[] {
  const { scene } = useAtomValue(recipeAtom);
  return SCENE_ROWS.map((row) => ({
    ...row,
    phrases: row.id === "shot" ? scene.shot.filter((p) => !isFrame(p)) : scene[row.id],
    onOpen: (shown) => onOpen(row.id, shown),
  }));
}
