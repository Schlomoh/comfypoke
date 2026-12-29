// A model setup: which model file, in which family, with which steps, CFG and LoRAs. Saved from the Model tab under
// a name, applied back to it, and picked for each pass of an edit (dress, finish, repaint).

import type { Lora, Render, Upscale } from "@/domain/library/render";
import { isRecord, isText } from "@/domain/parse";
import type { Recipe } from "@/domain/recipe/recipe";
import { legacyUnet } from "@/domain/recipe/recipe";

/** What a pass of the server runs with; steps and cfg null mean the model's own defaults. */
export type Pass = { unet: string; family: string; steps: number | null; cfg: number | null; loras: Lora[] };
export type Setup = Pass & { id: string; name: string; at: number };

/** Always there, before any of yours: the stock model of each family. */
export const BUILT_IN: readonly Setup[] = [
  {
    id: "zimage-turbo",
    name: "Z-Image Turbo",
    unet: "z_image_turbo_bf16.safetensors",
    family: "zimage",
    steps: null,
    cfg: null,
    loras: [],
    at: 0,
  },
  {
    id: "krea2-turbo",
    name: "Krea 2 Turbo",
    unet: "krea2_turbo_bf16.safetensors",
    family: "krea2",
    steps: null,
    cfg: null,
    loras: [],
    at: 0,
  },
];

/** Look as it is, under a name; only the stack's own LoRAs switched on come along, not a character's. */
export const setupOf = (r: Recipe, family: string, name: string): Setup => ({
  id: crypto.randomUUID(),
  name,
  unet: r.unet,
  family,
  steps: r.steps,
  cfg: r.cfg,
  loras: r.loras.filter((l) => l.on && !l.from).map(({ name: n, strength }) => ({ name: n, strength })),
  at: Date.now(),
});

/** A setup into Look; `suggested` is the family the model list gives its file, left implicit when it matches. The
 * cast's character LoRAs stay where they are (domain/looks/loras.ts swaps them when the family changes). */
export const applySetup = (r: Recipe, s: Setup, suggested?: string): Recipe => ({
  ...r,
  unet: s.unet,
  family: s.family === suggested ? null : s.family,
  steps: s.steps,
  cfg: s.cfg,
  loras: [...r.loras.filter((l) => l.from), ...s.loras.map((l) => ({ ...l, on: true }))],
});

/** Only what the server runs a pass with: a setup's name and id stay on the device. */
export const toPass = ({ unet, family, steps, cfg, loras }: Pass): Pass => ({
  unet,
  family,
  steps,
  cfg,
  loras,
});

/** What a render was made with, as a pass: edits run with the image's own model unless another is picked. With a
 * finish, that is the finish's model, which gave the image its look. */
export const passOf = (r: Render): Pass =>
  r.finish?.family && Array.isArray(r.finish.loras) && !r.edit // a stored finish is whole, or not used
    ? toPass(r.finish)
    : {
        unet: r.unet ?? legacyUnet(r.model),
        family: r.family,
        steps: r.steps,
        cfg: r.cfg,
        loras: r.loras ?? [],
      };

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function parseSetup(raw: unknown): Setup | null {
  if (!isRecord(raw) || !isText(raw.id) || !isText(raw.name) || !isText(raw.unet) || !isText(raw.family))
    return null;
  if (!raw.name.trim() || !/\.(safetensors|gguf)$/.test(raw.unet) || !raw.family) return null;
  const loras = Array.isArray(raw.loras) ? raw.loras : [];
  return {
    id: raw.id,
    name: raw.name,
    unet: raw.unet,
    family: raw.family,
    steps: isNum(raw.steps) ? raw.steps : null,
    cfg: isNum(raw.cfg) ? raw.cfg : null,
    loras: loras.flatMap((l) =>
      isRecord(l) && isText(l.name) && isNum(l.strength) ? [{ name: l.name, strength: l.strength }] : [],
    ),
    at: isNum(raw.at) ? raw.at : Date.now(),
  };
}

/** The model that gave an image its look, its finish's when it had one, to go over it again. */
export function ownModel(r: Render) {
  const { unet, family, loras } = passOf(r);
  // another model than the one it was written for does not get the negative
  return {
    unet,
    family,
    loras,
    negative: unet === (r.unet ?? legacyUnet(r.model)) ? (r.negative ?? "") : "",
  };
}

/** An upscale's touch-up pass: the image's own model again, lightly, its words added to the image's prompt; null
 * without words. */
export function retouchOf(r: Render, u: Upscale) {
  if (!u.prompt.trim()) return null;
  return { ...ownModel(r), prompt: `${r.prompt} ${u.prompt.trim()}`, denoise: u.denoise };
}
