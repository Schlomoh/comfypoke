// Video mode's first question: the image the clip starts from, words alone, or words and what reference images show. Set
// from here, or by Animate or Use as reference on any image.
import { useAtom, useAtomValue } from "jotai";
import { useState } from "react";

import { useThumb } from "@/data/db/renders";
import { useSaved } from "@/data/db/saved";
import { useCatalog } from "@/data/queries";
import { describe } from "@/domain/format";
import { isPicture, type Render } from "@/domain/library/render";
import { inUse, laterShots, withReferences } from "@/domain/recipe/recipe";
import { KEEP } from "@/domain/recipe/script";
import { ImageSource, LibraryPicker } from "@/features/prompt/image-source";
import { References } from "@/features/prompt/references";
import { useClipStack } from "@/state/stacks";
import { recipeAtom, rendersAtom, stageAtom, startAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { LineArea } from "@/ui/field";
import { Section } from "@/ui/section";
import { Segmented } from "@/ui/segmented";
import { Heading, Note } from "@/ui/text";

/** What the clip holds on to of its image. The words go into the prompt as they stand. "The framing
 * and the light" was tried with and without, on one image and seed: the clips came out all but the same. */
function Keeps() {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const { keep } = recipe.video;
  const put = (to: string | null) => setRecipe((r) => ({ ...r, video: { ...r.video, keep: to } }));
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-6 items-center justify-between">
        <Heading>Keeps</Heading>
        {keep !== null && keep !== KEEP && (
          <Button variant="text" size="inline" onClick={() => put(null)}>
            reset
          </Button>
        )}
      </div>
      <LineArea
        value={keep ?? KEEP}
        onText={put}
        aria-label="What the clip keeps of the image"
        placeholder="nothing said: the model decides"
      />
      <Note>What stays as it is in the image, in your words. They go into the prompt.</Note>
    </div>
  );
}

function Chosen({
  render,
  onChange,
  onClear,
}: {
  render: Render;
  onChange: () => void;
  onClear: () => void;
}) {
  const url = useThumb(render.id);
  const { people } = useClipStack();
  const { rows } = inUse(useAtomValue(recipeAtom));
  const names = useSaved()
    .filter((s) => people.some((p) => p.savedId === s.id))
    .map((s) => s.name);
  return (
    <>
      <div className="flex items-center gap-3">
        <div className="size-16 shrink-0 border border-line bg-panel">
          {url && <img src={url} alt="" className="size-full object-cover" />}
        </div>
        <span className="line-clamp-3 min-w-0 flex-1 text-xs text-muted">
          {render.title ?? (render.prompt || describe(render))}
        </span>
        <Button onClick={onChange}>Change</Button>
        <Button variant="icon" size="square" onClick={onClear} aria-label="Start from words instead">
          ×
        </Button>
      </div>
      {rows && <Keeps />}
      {names.length > 0 && <Note>Shows {names.join(" and ")}, whose LoRAs for clips come along.</Note>}
    </>
  );
}

/** The image a clip ends on. Not with cuts: H3 draws one path from the first frame to the last. */
function EndsOn() {
  const [{ video }, setRecipe] = useAtom(recipeAtom);
  const url = useThumb(video.end ?? "");
  const known = useAtomValue(rendersAtom)?.some((r) => r.id === video.end);
  const put = (end: string | null) => setRecipe((r) => ({ ...r, video: { ...r.video, end } }));
  if (laterShots(video).length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <Heading>Ends on</Heading>
      {video.end ? (
        <div className="flex items-center gap-3">
          <div className="size-16 shrink-0 border border-line bg-panel">
            {url && <img src={url} alt="" className="size-full object-cover" />}
          </div>
          <Note tone={known ? undefined : "warn"} className="min-w-0 flex-1">
            {known
              ? "Say in Motion how it gets there. One shot: no cuts."
              : "The image it ended on was deleted."}
          </Note>
          <Button variant="icon" size="square" onClick={() => put(null)} aria-label="End anywhere">
            ×
          </Button>
        </div>
      ) : (
        <ImageSource title="End on" onPick={put} />
      )}
    </div>
  );
}

const FROM = [
  { value: "words", label: "Words" },
  { value: "image", label: "Image" },
  { value: "references", label: "References" },
] as const;

export function StartsFrom() {
  const start = useAtomValue(startAtom);
  const stage = useAtomValue(stageAtom).render;
  const [{ video }, setRecipe] = useAtom(recipeAtom);
  const offered = useCatalog().catalog.video;
  const [picking, setPicking] = useState(false);
  const put = (id: string | null) =>
    setRecipe((r) => ({ ...r, video: { ...withReferences(r.video, false), start: id } }));
  const referenced = (on: boolean) => setRecipe((r) => ({ ...r, video: withReferences(r.video, on) }));
  const from = video.start ? "image" : "words";
  const choose = (to: (typeof FROM)[number]["value"]) => {
    if (to === "references") return referenced(true);
    referenced(false);
    if (to === "words") put(null);
    else if (!video.start) {
      if (stage && isPicture(stage)) put(stage.id);
      else setPicking(true);
    }
  };
  return (
    <Section
      title="Starts from"
      tip="An image is the clip's first frame: it shows who and where, so only what moves and what is heard are written. From words, the people and the scene are described as for an image. References are images the clip takes somebody, an outfit, a place or a style from, in a shot of its own."
    >
      <Segmented
        value={video.referenced ? "references" : from}
        options={offered?.references || video.referenced ? FROM : FROM.slice(0, 2)}
        onChange={choose}
      />
      {video.referenced && <References />}
      {start.state === "image" && (
        <Chosen render={start.render} onChange={() => setPicking(true)} onClear={() => put(null)} />
      )}
      {start.state === "image" && offered?.both_frames && <EndsOn />}
      {start.state === "loading" && <Note>Opening…</Note>}
      {start.state === "gone" && (
        <div className="flex items-center gap-3">
          <Note tone="warn" className="min-w-0 flex-1">
            The image it started from was deleted.
          </Note>
          <Button onClick={() => put(null)}>Use words</Button>
        </div>
      )}
      {!video.referenced && (start.state === "none" || start.state === "gone") && (
        <>
          {start.state === "none" && <Note tone="muted">Words alone. Or pick an image:</Note>}
          <ImageSource title="Start from" onPick={put} />
        </>
      )}
      <LibraryPicker
        open={picking}
        title="Start from"
        onClose={() => setPicking(false)}
        onPick={(r) => put(r.id)}
      />
    </Section>
  );
}
