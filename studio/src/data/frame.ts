// A frame cut out of a picture as a PNG: its pixels as they are, and black where it reaches past the edges, which the GPU is told
// by a second picture, white there.
import type { Frame } from "@/domain/library/frame";

const SENT = 2 ** 21; // pixels sent at most: the GPU works at half of it

async function draw({ w, h }: Frame, scale: number, on: (c: OffscreenCanvasRenderingContext2D) => void) {
  const canvas = new OffscreenCanvas(Math.round(w * scale), Math.round(h * scale));
  const c = canvas.getContext("2d");
  if (!c) throw new Error("this browser could not cut the picture");
  c.imageSmoothingQuality = "high";
  on(c);
  return canvas.convertToBlob({ type: "image/png" });
}

/** `whole`: at the picture's own resolution, to keep; else no larger than the GPU has use for. */
export async function cutOut(photo: Blob, { box, past }: { box: Frame; past: boolean }, whole = false) {
  const bmp = await createImageBitmap(photo, { imageOrientation: "from-image" });
  try {
    const scale = whole ? 1 : Math.min(1, Math.sqrt(SENT / (box.w * box.h)));
    const at = [-box.x * scale, -box.y * scale, bmp.width * scale, bmp.height * scale] as const;
    const image = await draw(box, scale, (c) => {
      c.fillStyle = "#000";
      c.fillRect(0, 0, c.canvas.width, c.canvas.height);
      c.drawImage(bmp, ...at);
    });
    if (!past) return { image };
    const blank = await draw(box, scale, (c) => {
      c.fillStyle = "#fff";
      c.fillRect(0, 0, c.canvas.width, c.canvas.height);
      c.fillStyle = "#000";
      c.fillRect(...at);
    });
    return { image, blank };
  } finally {
    bmp.close();
  }
}
