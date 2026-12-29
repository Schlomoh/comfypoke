import { useAtomValue } from "jotai";

import { useCatalog } from "@/data/queries";
import { modelName } from "@/domain/format";
import { checkpointOf, qualityOf, sampling } from "@/domain/recipe/clip";
import { recipeAtom, startAtom } from "@/state/studio";

/** What the run line says of the next clip: "5 s · Fast · 4:5"; from an image the shape is the image's. */
export function useClipSaid() {
  const { video } = useAtomValue(recipeAtom);
  const start = useAtomValue(startAtom).state;
  const offered = useCatalog().catalog.video;
  const quality = offered && (qualityOf(video, offered)?.label ?? `${sampling(video, offered).steps} steps`);
  return [
    offered && (video.referenced ? video.refUnet : video.unet) && modelName(checkpointOf(video, offered)), // the deploy's own goes without saying
    video.referenced && "references",
    `${video.seconds} s`,
    quality,
    start === "none" && video.aspect,
  ];
}
