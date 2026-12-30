// How things are written on screen and in file names.
import { clipSaid, type Clip, type Part, type Render } from "@/domain/library/render";

/** Model files whose name reads badly without its packing. */
const NAMES: Record<string, string> = { minimax_h3_fl2va_pruned_int8_convrot: "MiniMax H3" };

export const shortName = (file: string) => file.replace(/\.(safetensors|gguf)$/, "");

/** What precision and packing a file name says, which a person does not need to read: bf16, fp8_e4m3fn, q8_0. */
const PACKING =
  /^(bf16|fp16|fp32|fp8|fp4|e4m3fn|e5m2|scaled|q\d(_\w+)?|gguf|pruned|ema|nf4|int8|convrot|mixed)$/i;

/** A model file as a name to read: "krea2_turbo_bf16.safetensors" is "Krea2 Turbo". The file stays in the record. */
export function modelName(file: string) {
  const known = Object.keys(NAMES).find((k) => file.startsWith(k));
  if (known) return NAMES[known];
  const words = shortName(file.split("/").at(-1) ?? file)
    .replace(/[_-]q\d+(_[a-z0-9]+)*$/i, "") // a GGUF quantization: Q8_0, Q4_K_M
    .split(/[_\-\s]+/)
    .filter((w) => w && !PACKING.test(w));
  return words.length ? words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") : shortName(file);
}

type Described = {
  unet?: string;
  model?: string;
  width: number;
  height: number;
  seed: number;
  steps?: number;
  cfg?: number;
  uploaded?: string;
  video?: Clip;
};
// unet, steps and cfg are missing on renders saved before the model panel existed
export const describe = (p: Described) =>
  p.uploaded
    ? `photo · ${p.width}×${p.height}`
    : [
        p.unet ? modelName(p.unet) : p.model,
        p.video && clipSaid(p.video),
        `${p.width}×${p.height}`,
        p.steps && `${p.steps} st`,
        p.cfg && `cfg ${p.cfg}`,
        `seed ${p.seed}`,
      ]
        .filter(Boolean)
        .join(" · ");

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export const duration = (s: number) => (s < 90 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`);

/** A part joined to a clip, as its details show it. */
export const partRow = ({ before, text, seconds, unet, seed }: Part): [string, string] => [
  before ? "Led into by" : "Continued",
  `${text} · ${seconds} s · ${shortName(unet)} · seed ${seed}`,
];

const safe = (name: string) => name.replace(/[^\w-]+/g, "_").slice(0, 60);
// a picture framed anew, and a clip gone on, have the seed of the one they came from: their id tells them apart
// a photo by its own name and its id: photos have no seed to tell them apart
export const fileName = (r: Render) =>
  r.uploaded
    ? `photo-${safe(r.uploaded.replace(/\.[^.]+$/, ""))}-${r.id.slice(0, 8)}${r.upscale ? "-up" : ""}`
    : `studio-${r.characterName ? `${safe(r.characterName)}-` : ""}${r.seed}${r.reframe || r.continued ? `-${r.id.slice(0, 8)}` : ""}${r.upscale || r.enhance ? "-up" : ""}`;

/** The file type a render leaves the device as. */
export const extension = (r: Render) => (r.video ? "mp4" : "png");

/** The middle value: a cold boot skews a mean, not a median. */
export const median = (xs: readonly number[]) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A number typed into a setting. Empty, zero or nonsense means "the default", as a missing value does on the server. */
export function typedNumber(v: string, whole = false) {
  const n = whole ? Math.round(Number(v)) : Number(v);
  return v.trim() === "" || !Number.isFinite(n) || n <= 0 ? null : n;
}
