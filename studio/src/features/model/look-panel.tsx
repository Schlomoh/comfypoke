// The Look tab: how pictures are made rather than what is in them. The look it is on top (look-sheet.tsx), the model and the LoRA
// stack that make it, sampling last. What a single run is set to (size, seeds, draft, finish, upscale) is the dock's.
// In Video mode it is the same for clips (clip-look.tsx), with settings of their own.
import { useAtomValue } from "jotai";

import { ClipLook } from "@/features/model/clip-look";
import { DownloadModel } from "@/features/model/download-sheet";
import { LookHead } from "@/features/model/look-sheet";
import { Loras } from "@/features/model/loras";
import { ModelSection } from "@/features/model/model-section";
import { SamplingSection } from "@/features/model/sampling";
import { recipeAtom } from "@/state/studio";

export function LookPanel() {
  const clip = useAtomValue(recipeAtom).mode === "video";
  return (
    <div>
      {clip ? <ClipLook /> : <ImageLook />}
      <DownloadModel />
    </div>
  );
}

function ImageLook() {
  return (
    <div>
      <LookHead />
      <ModelSection />
      <Loras key="image" />
      <SamplingSection />
    </div>
  );
}
