// What is on the volume, and what a recipe resolves to against it.
import type { Recipe } from "@/domain/recipe/recipe";

export type Model = { file: string; family: string; verified: boolean; steps: number; cfg: number };
export type Family = { id: string; label: string; steps: number; cfg: number };
/** The video model of the deploy: no image model, but a LoRA family of its own. */
export type VideoModel = {
  id: string;
  label: string;
  unet: string; // the deploy's own checkpoint
  // turbo: its name says it has one merged in; frames, references: what it starts a clip from
  models: { file: string; verified: boolean; turbo: boolean; frames: boolean; references: boolean }[];
  references: { unet: string; max: number } | null; // the deploy's own checkpoint for them; null: it has none
  loras: string[]; // the volume's LoRAs whose name says they are for it
  samplers: string[]; // the usual one first
  schedulers: string[];
  max_steps: number;
  seconds: number[];
  enhance?: boolean; // whether a finished clip can be made sharper and smoother; an older deploy cannot
  // a part made to go with a finished clip: how long it really is, by its seconds, what of it repeats the clip, and how long all of
  // it may get; an older deploy makes none
  extend?: { lengths: Record<string, number>; overlap: number; longest: number };
  enhance_both?: number; // seconds up to which a clip can be made sharper and smoother at once
  both_frames?: Record<string, string>; // the same for one that also ends on an image, by its seconds; an older deploy has none
  first_frame: string; // what the server puts before the prompt of a clip from an image
  qualities: { id: string; label: string; steps: number; turbo: boolean }[]; // presets of steps and turbo
};
export type Catalog = {
  models: Model[];
  families: Family[];
  loras: string[];
  pictures?: string[]; // the families that take the place and the person from pictures; none on an older deploy
  video?: VideoModel | null;
};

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
