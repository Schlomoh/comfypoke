// The studio endpoint (comfy_modal/studio/api). Same origin, so the key cookie rides along.

import type { Clip, Enhance, Hold, Lora, Params } from "@/domain/library/render";
import type { Catalog } from "@/domain/looks/catalog";
import type { Download, Found, Kind, Site } from "@/domain/looks/download";
import type { Pass } from "@/domain/looks/setup";

export type Request = Omit<Params, "family" | "seed" | "steps" | "cfg" | "reference" | "finish"> & {
  finish?: (Pass & { denoise: number }) | null; // a second pass with a saved setup
  family: string | null;
  seed: number | null;
  steps: number | null;
  cfg: number | null;
  stop_after?: boolean; // stop the GPU once the queue is empty; the latest request decides, absent leaves it as it is
  reference?: ImageRef; // face photo the head swap puts on the person
  person?: ImageRef; // or the one the person is drawn from
  place?: ImageRef; // the picture it is set in
  reference_at?: { slot: number; sides: string[] } | null; // whose head it is, in a picture of several
  face_side?: string; // where the one person of a picture with others in it stands, whose face is meant
  // the face pass with several people: each one's description, own LoRAs, side and face photo (graphs._facepasses)
  face_people?: { text: string; loras: Lora[]; side: string; face?: ImageRef }[];
};
/** A clip, from an image, from references or, with a size, from words alone (api/video.py). */
export type AnimateRequest = Omit<Clip, "quality" | "sound" | "keep" | "references"> & {
  script: string;
  unet: string;
  steps: number;
  prompt: string;
  loras: Lora[];
  seed?: number | null;
  image?: ImageRef;
  last?: ImageRef; // the image it ends on, beside `image`
  references?: ImageRef[]; // in place of `image`: what the script calls <Picture 1> and on
  width?: number;
  height?: number;
  stop_after?: boolean;
};
/** An upscale: SeedVR2 to `megapixels`, with an optional prompt retouch at the image's own size first. */
export type UpscaleRequest = {
  image: ImageRef; // PNG
  megapixels: number;
  seed?: number | null;
  retouch?: {
    unet: string;
    family: string | null;
    prompt: string;
    negative: string;
    loras: Lora[];
    denoise: number;
  } | null;
  stop_after?: boolean;
};
export const UPSCALE_MEGAPIXELS = [2, 4, 8] as const; // as graphs.UPSCALE_MEGAPIXELS on the server
export const FACE_FAMILIES: readonly string[] = ["krea2"]; // as graphs.HEADSWAP_FAMILIES: the head swap is a Krea 2 LoRA
/** A pass that goes lightly over what another drew, at `denoise`; `negative` only for its own model's. */
export type FinishPass = Pass & { negative?: string; denoise: number };
/** A finished clip made sharper, smoother or both (graphs.enhance). */
export type EnhanceRequest = Enhance & { clip: ImageRef; seconds: number; stop_after?: boolean };
/** A part made to go with finished clips, joined to them (graphs.part): after `clip`, before `next`, or between the two; on the
 * side without a clip it may begin on `image` or end on `last`. `reference` is a picture of who is in it. */
export type ExtendRequest = Omit<AnimateRequest, "references" | "width" | "height"> & {
  reference?: ImageRef;
  clip?: ImageRef;
  next?: ImageRef;
};
/** A frame cut out of an image (graphs.reframe): `blank`, white where it reaches past the edges, is drawn from `prompt`, and
 * `change` goes over it with the image's own model. */
export type ReframeRequest = {
  image: ImageRef;
  blank?: ImageRef;
  prompt: string;
  change: UpscaleRequest["retouch"];
  stop_after?: boolean;
};
/** Repaint the masked part of an image (graphs.inpaint): Z-Image's inpainting draws `prompt` there, then optionally
 * another setup finishes it; a face photo's head swap runs on the finish's Krea 2. */
export type InpaintRequest = {
  prompt: string;
  dresser: Pass; // a Z-Image setup
  finish: FinishPass | null;
  seed: number | null;
  image: ImageRef; // PNG
  mask: ImageRef; // PNG of the image's size, white where to repaint
  target: string; // what the mask was found as, recorded only; the mask is what is replaced
  reference?: ImageRef; // face photo
  stop_after?: boolean;
};
/** The passes of a dressing: Z-Image dresses, held to each person's fitted body when one is sent, then optionally
 * another model finishes it. */
export type DressRequest = { hold: Hold; dresser: Pass; finish: FinishPass | null };
/** Everyone on an image at once (graphs.people): each person by their face's box as /api/faces found it, with an
 * outfit over their area as the stage shows it, their face redrawn, or both. */
export type PeopleRequest = {
  image: ImageRef;
  seed: number | null;
  people: {
    box: [number, number, number, number] | null; // their face as /api/faces found it; null when no face was found
    text: string; // who they are, for their face
    loras: Lora[]; // their face's
    outfit: string | null;
    mask?: ImageRef; // their area as the stage shows it, the image's size: what an outfit goes over, required with one
    body?: ImageRef; // their fitted body's depth from api.body, the image's size; none: dressed without a body
    redraw: boolean;
  }[];
  dress: DressRequest | null; // when anyone is dressed
  face: (Pass & { negative: string; denoise: number }) | null; // when any face is redrawn
  stop_after?: boolean;
};

export type GpuState = "cold" | "starting" | "warm" | "busy";
export type Gpu = {
  state: GpuState;
  booted: boolean; // ComfyUI is up on the worker; "busy" alone may still be a cold boot
  running: number;
  gpu: string;
  rate_per_hour: number;
  idles_in: number | null;
  session_cost: number;
  credits: { used: number; left: number; monthly: number } | null;
  stop_after: boolean; // stops by itself once the queue is done
  build: string; // the app the server serves now: its entry script, "" when unknown
};
export type Started = Params & { id: string };

export class Locked extends Error {}
/** The studio no longer has an image sent before (410: it restarted): send it again (data/images.ts). */
export class Gone extends Error {}
/** The image key was wrapped for an older deploy's worker (412): fetch /api/transport again (data/images.ts). */
export class Stale extends Error {}

const detail = (body: unknown) => {
  if (typeof body !== "object" || body === null) return undefined;
  const { detail: d, error } = body as { detail?: unknown; error?: unknown };
  if (typeof d === "string") return d;
  return typeof error === "string" ? error : undefined;
};

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(path, {
    ...init,
    headers: init.body
      ? {
          "Content-Type":
            init.body instanceof Blob ? init.body.type || "application/octet-stream" : "application/json",
        }
      : undefined,
  });
  if (r.status === 401) throw new Locked();
  if (r.status === 410) throw new Gone("The studio restarted and lost the images sent to it. Try again.");
  if (r.status === 412) throw new Stale("The studio was redeployed while this was being sent. Try again.");
  // Anything but JSON is not the studio answering: a dev server without its proxy serves the
  // app's own index.html with 200, a proxy in trouble serves an error page.
  if (!r.headers.get("content-type")?.includes("application/json"))
    throw new Error(
      r.ok
        ? "The studio API is not answering. In development, start Vite with STUDIO_URL set."
        : `HTTP ${r.status}`,
    );
  const body: unknown = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(detail(body) ?? `HTTP ${r.status}`);
  return body as T;
}

/** An image the studio already has, by its hash (data/images.ts); sent in place of the base64 itself. */
export type ImageRef = { ref: string };
/** The workspace's image key wrapped for this deploy's worker, and the id of the public key it was wrapped with. */
export type WrappedKey = { kid: string; key: string };

const post = <T>(path: string, data?: unknown) =>
  call<T>(path, { method: "POST", body: data === undefined ? undefined : JSON.stringify(data) });

/** A point on an image in whole pixels, as SAM takes taps. */
export type Pt = { x: number; y: number };

/** A model site's token, named for the site: the studio refuses it for a link of another. */
type SiteToken = { site: Site | null; value: string };

export const api = {
  login: (key: string) => post<{ ok: true }>("/api/login", { key }),
  models: () => call<Catalog>("/api/models"),
  /** What a link to a model leads to. A token goes to its own site, asked by the studio. */
  findModel: (q: { link: string; token?: SiteToken }) => post<Found>("/api/downloads/find", q),
  download: (d: { url: string; name: string; kind: Kind; h3: boolean; token?: SiteToken }) =>
    post<{ id: string; name: string }>("/api/downloads", d),
  downloads: () => call<{ downloads: Download[] }>("/api/downloads"),
  forgetDownload: (id: string) => call<unknown>(`/api/downloads/${id}`, { method: "DELETE" }),
  // Every request that makes an image carries the key it comes back sealed with (data/images.ts).
  generate: (key: WrappedKey, p: Request) => post<Started>("/api/generate", { ...p, key }),
  upscale: (key: WrappedKey, u: UpscaleRequest) => post<Started>("/api/upscale", { ...u, key }),
  animate: (key: WrappedKey, a: AnimateRequest) => post<Started>("/api/animate", { ...a, key }),
  enhance: (key: WrappedKey, e: EnhanceRequest) => post<Started>("/api/enhance", { ...e, key }),
  extend: (key: WrappedKey, e: ExtendRequest) => post<Started>("/api/extend", { ...e, key }),
  reframe: (key: WrappedKey, r: ReframeRequest) => post<Started>("/api/reframe", { ...r, key }),
  inpaint: (key: WrappedKey, i: InpaintRequest) => post<Started>("/api/inpaint", { ...i, key }),
  /** One person's fitted body as depth, by their face's box (none: whoever is likeliest): what dressing holds to. */
  body: (key: WrappedKey, image: ImageRef, box: [number, number, number, number] | null) =>
    post<Started>("/api/body", { image, box, key }),
  /** What SAM finds by text, by tapped points (pixels) or both, white on black. */
  face: (key: WrappedKey, image: ImageRef, reference: ImageRef) =>
    post<Started>("/api/face", { image, reference, key }), // a score
  mask: (key: WrappedKey, image: ImageRef, text: string, points?: { positive: Pt[]; negative: Pt[] }) =>
    post<Started>("/api/mask", { image, text, points, key }),
  /** Every face on the picture and whose of `people` (by side, or face photo) it is, as a label image. */
  faces: (key: WrappedKey, image: ImageRef, people: { side: string; face?: ImageRef }[]) =>
    post<Started>("/api/faces", { image, people, key }),
  /** Each person's area (their face's box, or none, and the part's words), side by side in one image. */
  areas: (
    key: WrappedKey,
    image: ImageRef,
    people: { box: [number, number, number, number] | null; part: string }[],
  ) => post<Started>("/api/areas", { image, people, key }),
  people: (key: WrappedKey, p: PeopleRequest) => post<Started>("/api/people", { ...p, key }),
  /** What the small language model answers to a text: Sort it out (domain/recipe/sort.ts). */
  write: (key: WrappedKey, w: { instructions: string; text: string }) =>
    post<Started>("/api/write", { ...w, key }),
  transport: () => call<{ kid: string; spki: string }>("/api/transport"),
  /** A sealed image, once per image (data/images.ts); a PNG's size goes along, since the studio cannot read it. */
  putImage: (sealed: Blob, size?: { width: number; height: number }) =>
    call<ImageRef>(`/api/images${size ? `?w=${size.width}&h=${size.height}` : ""}`, {
      method: "POST",
      body: sealed,
    }),
  cancel: (id: string) => post<unknown>(`/api/jobs/${id}/cancel`),
  // also cancels; keepalive so it survives a reload right after
  forget: (id: string) => call<unknown>(`/api/jobs/${id}`, { method: "DELETE", keepalive: true }),
  gpu: () => call<Gpu>("/api/gpu"),
  wake: () => post<Gpu>("/api/gpu/wake"),
  stopAfter: (on: boolean) => post<Gpu>(`/api/gpu/stop-after?on=${on}`), // for the queue already running
  stop: (force = false) => post<Gpu>(`/api/gpu/stop${force ? "?force=true" : ""}`), // force ends running renders too
};

/** For requests whose answer nobody waits on: the server cleans up after itself either way. */
export const quietly = (p: Promise<unknown>) => void p.catch(() => {});
