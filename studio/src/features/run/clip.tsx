// The Run sheet's sections of a clip: how long, how good, and its shape when no image gives it one.
import { useAtom, useAtomValue } from "jotai";

import { useCatalog } from "@/data/queries";
import { ASPECTS, CLIP_SECONDS } from "@/domain/recipe/recipe";
import { useClipSize } from "@/state/generate-clip";
import { recipeAtom, startAtom } from "@/state/studio";
import { Section } from "@/ui/section";
import { Segmented } from "@/ui/segmented";
import { Note } from "@/ui/text";

export function ClipSections({ className }: { className?: string }) {
  const [{ video }, setRecipe] = useAtom(recipeAtom);
  const fromImage = useAtomValue(startAtom).state === "image";
  const size = useClipSize();
  const offered = useCatalog().catalog.video;
  const put = (change: Partial<typeof video>) =>
    setRecipe((r) => ({ ...r, video: { ...r.video, ...change } }));
  return (
    <>
      <Section title="Length" className={className}>
        <Segmented
          value={video.seconds}
          options={(offered?.seconds ?? CLIP_SECONDS).map((s) => ({ value: s, label: `${s} s` }))}
          onChange={(seconds) => put({ seconds })}
        />
      </Section>
      <Section title="Quality" className={className}>
        <Segmented
          value={video.quality}
          options={(offered?.qualities ?? []).map((q) => ({ value: q.id, label: q.label }))}
          onChange={(quality) => put({ quality })}
        />
        <Note>Best takes 20 steps in place of 8, and about two and a half times as long.</Note>
      </Section>
      <Section
        title="Shape"
        className={className}
        right={
          <span className="font-mono text-xs text-faint tabular-nums">
            {size.width}×{size.height}
          </span>
        }
      >
        {fromImage ? (
          <Note>The shape of the image it starts from.</Note>
        ) : (
          <Segmented
            value={video.aspect}
            options={ASPECTS.map((a) => ({ value: a.label, label: a.label }))}
            onChange={(aspect) => put({ aspect })}
          />
        )}
      </Section>
    </>
  );
}
