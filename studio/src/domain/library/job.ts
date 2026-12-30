// A render in flight, as its event stream reports it.
import type { Params } from "@/domain/library/render";

export type Job = {
  id: string;
  params?: Params;
  startedAt: number;
  stage?: string;
  step: number;
  steps: number;
  preview?: string;
  error?: string;
  file?: Blob; // set only when storing it on this device failed: the person can still download it
  saved?: boolean; // stored as a render under the same id; dropped once the library shows it
  source?: string; // the image an edit or upscale is made from
};

/** What came back, as the worker sealed it: the image, or a clip and its first frame. */
export type Sealed = { image: string; video?: string };
/** Why a finished job cannot be kept, or null: a clip needs its video as well as its first frame. */
export function incomplete(params: Params | undefined, got: Sealed) {
  if (!got.image || !params) return "The render finished but no image came back.";
  return params.video && !got.video ? "The render finished but no clip came back." : null;
}

export const running = (j: Job) => !j.error;
export const isUpscale = (j: Job) => j.params?.family === "seedvr2";

/** A picture framed anew. */
export const isReframe = (j: Job) => j.params?.family === "reframe";
/** Another part of a clip. */
export const isPart = (j: Job) => !!j.params?.video && !!j.source && !isEnhance(j);
export const isEnhance = (j: Job) => j.params?.family === "enhance";

export function status(job: Job, booted?: boolean) {
  switch (job.stage) {
    case "loading":
      return "Loading model";
    case "encoding":
      return "Encoding prompt";
    case "sampling":
      return job.steps ? `Step ${job.step}/${job.steps}` : "Sampling";
    case "upscaling":
      return "Upscaling";
    case "masking":
      return "Finding the area";
    case "fitting":
      return "Fitting the body";
    case "dressing":
      return "Dressing";
    case "swapping":
      return job.steps ? `Swapping the face ${job.step}/${job.steps}` : "Swapping the face";
    case "refining":
      return job.steps ? `Refining the face ${job.step}/${job.steps}` : "Refining the face";
    case "comparing":
      return "Comparing the faces";
    case "decoding":
      return "Decoding";
    case "smoothing":
      return "Smoothing";
    case "sharpening":
      return "Sharpening";
    case "saving":
      return "Writing the clip";
    default:
      return booted === false ? "Booting GPU, up to 2 min" : "Queued";
  }
}

export function progress(job: Job) {
  if (job.stage === "decoding" || job.stage === "saving") return 1;
  return job.steps ? job.step / job.steps : 0;
}
