// The Look tab: how pictures are made rather than what is in them. The look it is on top (look-sheet.tsx), the model and the LoRA
// stack that make it, sampling last. What a single run is set to (size, seeds, draft, finish, upscale) is the dock's.
// In Video mode there is one model, so the tab is its LoRA stack.
import { useAtomValue } from "jotai";

import { useCatalog } from "@/data/queries";
import { LookHead } from "@/features/model/look-sheet";
import { Loras } from "@/features/model/loras";
import { ModelSection } from "@/features/model/model-section";
import { SamplingSection } from "@/features/model/sampling";
import { recipeAtom } from "@/state/studio";
import { Section } from "@/ui/section";
import { Note } from "@/ui/text";

function ClipLook() {
  const video = useCatalog().catalog.video;
  return (
    <div>
      <Section title="Model">
        <p className="text-[13px]">{video?.label ?? "No video model in this deploy"}</p>
        <Note>
          Clips have LoRAs of their own; the look for images stays as it is. Quality is in the Run line.
        </Note>
      </Section>
      <Loras key="video" />
    </div>
  );
}

export function LookPanel() {
  if (useAtomValue(recipeAtom).mode === "video") return <ClipLook />;
  return (
    <div>
      <LookHead />
      <ModelSection />
      <Loras key="image" />
      <SamplingSection />
    </div>
  );
}
