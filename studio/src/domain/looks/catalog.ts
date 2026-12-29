// What is on the volume, and what a recipe resolves to against it.
import type { Recipe } from "@/domain/recipe/recipe";

export type Model = { file: string; family: string; verified: boolean; steps: number; cfg: number };
export type Family = { id: string; label: string; steps: number; cfg: number };
/** The video model of the deploy: no image model, but a LoRA family of its own. */
export type VideoModel = {
  id: string;
  label: string;
  unet: string;
  seconds: number[];
  keep: string; // what a clip holds on to of its image unless told otherwise (graphs.KEEP)
  qualities: { id: string; label: string; steps: number }[];
};
export type Catalog = { models: Model[]; families: Family[]; loras: string[]; video?: VideoModel | null };

/** What a LoRA can be made for: every image family, and the video model. */
export const loraFamilies = ({ families, video }: Catalog): { id: string; label: string }[] =>
  video ? [...families, video] : families;

/** What will actually be sent: the family the person picked or the one suggested, and its defaults. */
export function resolve(recipe: Recipe, catalog: Catalog) {
  const model = catalog.models.find((m) => m.file === recipe.unet);
  const family = catalog.families.find((f) => f.id === (recipe.family ?? model?.family ?? "krea2"));
  // a verified model's own settings apply only in the family it was verified in
  const defaults = model && family && model.family === family.id ? model : family;
  const steps = recipe.steps ?? defaults?.steps ?? 8;
  const cfg = recipe.cfg ?? defaults?.cfg ?? 1;
  return { model, family, defaults, steps, cfg, negative: cfg > 1 };
}
