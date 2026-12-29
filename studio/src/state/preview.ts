// A look at a render before an edit is sent: the fitted bodies (/api/body), what SAM finds by words or taps (/api/mask),
// the faces and people's areas (/api/faces, /api/areas), and the face match (/api/face). Each is one GPU job with one
// image (or a score, or a text), outside the library and never stored. What runs is kept here by a key, with its stage, so a look
// keeps running when the tab that asked for it closes and the same one is not started twice.
import { useEffect, useReducer } from "react";

import { api, quietly, type ImageRef, type Started } from "@/data/api";
import { loadImage } from "@/data/db/renders";
import type { Space } from "@/data/db/space";
import { imageRef, openBase64, openText, withImages, type Transport } from "@/data/images";

type Entry = { stage?: string };
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const put = (key: string, e: Entry) => {
  entries.set(key, { ...entries.get(key), ...e });
  for (const l of listeners) l();
};
const RETRIES = 5; // reconnects in a row with nothing heard before giving up on the stream

type Result = { image: string; text: string; score?: number | null }; // the image as base64, still sealed; a face match's score

/** The job's result, or why it failed; the stage as it goes. */
function follow(id: string, onStage: (stage: string) => void) {
  return new Promise<Result>((resolve, reject) => {
    const es = new EventSource(`/api/jobs/${id}/events`);
    let image = "";
    let text = "";
    let score: number | null | undefined;
    let lost = 0;
    const on = (name: string, fn: (data: never) => void) =>
      es.addEventListener(name, (e) => {
        lost = 0;
        fn(JSON.parse((e as MessageEvent<string>).data) as never);
      });
    on("stage", onStage);
    on("image", (b64: string) => (image = b64));
    on("text", (b64: string) => (text = b64));
    on("score", (s: number | null) => (score = s));
    on("done", () => {
      es.close();
      resolve({ image, text, score });
    });
    on("failed", ({ message }: { message: string }) => {
      es.close();
      reject(new Error(message));
    });
    es.addEventListener("error", () => {
      // CONNECTING is EventSource retrying by itself, which the server's 100 s streams make routine
      if (es.readyState !== EventSource.CLOSED && ++lost < RETRIES) return;
      es.close();
      reject(new Error("lost the connection to the studio"));
    });
  }).finally(() => quietly(api.forget(id)));
}

/** One preview job from start to its image (base64 PNG), opened with the workspace's key. */
export const preview = async (
  space: Space,
  start: () => Promise<Started>,
  onStage: (stage: string) => void = () => {},
) => {
  const { image } = await follow((await start()).id, onStage);
  if (!image) throw new Error("the preview finished but no image came back");
  return openBase64(space, image).catch(() => {
    throw new Error("the preview came back but did not open with this workspace's key");
  });
};

/** A look at a render's image: `send` starts the job with the image as sent; the image that comes back, opened. */
export const lookAt = (
  space: Space,
  renderId: string,
  send: (t: Transport, image: ImageRef) => Promise<Started>,
  onStage?: (stage: string) => void,
) =>
  preview(
    space,
    async () => withImages(space, async (t) => send(t, await imageRef(t, await loadImage(space, renderId)))),
    onStage,
  );

/** What the model writes to `text` under `instructions`, opened. */
export async function written(
  space: Space,
  ask: { instructions: string; text: string },
  onStage?: (stage: string) => void,
) {
  const job = await withImages(space, (t) => api.write(t.wire, ask));
  const { text } = await follow(job.id, onStage ?? (() => {}));
  if (!text) throw new Error("it finished but no answer came back");
  return openText(space, text);
}

/** The stage of what runs for `key`, as it goes; null when it is done. */
export const setStage = (key: string, stage: string | null) => put(key, { stage: stage ?? undefined });
export const stageOf = (key: string) => entries.get(key)?.stage ?? null;

/** A re-render whenever any look changes. */
function useLooks() {
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    listeners.add(rerender);
    return () => void listeners.delete(rerender);
  }, []);
}

export function useStage(key: string) {
  useLooks();
  return stageOf(key);
}

/** Every look running under `prefix`, with the rest of its key. */
export function useStages(prefix: string) {
  useLooks();
  return [...entries].flatMap(([key, e]) =>
    key.startsWith(prefix) && e.stage ? [{ rest: key.slice(prefix.length), stage: e.stage }] : [],
  );
}

/** A face match from start to its score: null when either picture had no face. */
export const faceScore = async (
  start: () => Promise<Started>,
  onStage: (stage: string) => void = () => {},
) => {
  const { score } = await follow((await start()).id, onStage);
  if (score === undefined) throw new Error("the face match finished but no score came back");
  return score;
};
