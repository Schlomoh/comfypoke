import { useAtomValue } from "jotai";

import { useCatalog } from "@/data/queries";
import { recipeAtom, startAtom } from "@/state/studio";

/** What the run line says of the next clip: "5 s · Fast · 4:5"; from an image the shape is the image's. */
export function useClipSaid() {
  const { video } = useAtomValue(recipeAtom);
  const start = useAtomValue(startAtom).state;
  const quality = useCatalog().catalog.video?.qualities.find((q) => q.id === video.quality)?.label;
  return [`${video.seconds} s`, quality, start === "none" && video.aspect];
}
