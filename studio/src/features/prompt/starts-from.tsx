// Video mode's first question: the image the clip starts from, words alone, or words and what reference images show. Set
// from here, or by Start frame on any image.
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useState } from "react";

import { useThumb } from "@/data/db/renders";
import { useSaved } from "@/data/db/saved";
import { useCatalog } from "@/data/queries";
import { describe } from "@/domain/format";
import { isPicture, type Render } from "@/domain/library/render";
import { endCut } from "@/domain/recipe/clip";
import { endWaiting, inUse, laterShots, withReferences } from "@/domain/recipe/recipe";
import { turned, unframed, unturned } from "@/domain/recipe/restore";
import { KEEP } from "@/domain/recipe/script";
import { ImageSource, LibraryPicker } from "@/features/prompt/image-source";
import { References } from "@/features/prompt/references";
import { useClipStack } from "@/state/stacks";
import {
  comingAtom,
  recipeAtom,
  reframeAtom,
  rendersAtom,
  stageAtom,
  startAtom,
  type Start,
} from "@/state/studio";
import { Button } from "@/ui/button";
import { LineArea } from "@/ui/field";
import { notify } from "@/ui/notify";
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
  const { video } = useCatalog().catalog;
  const setReframe = useSetAtom(reframeAtom);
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
      {video?.both_frames && (
        <Button
          onClick={() => setReframe({ id: render.id, pair: true })}
          title="Where on this picture, or past its edges, the clip starts, and where its camera ends"
        >
          Frame its start…
        </Button>
      )}
      {rows && <Keeps />}
      {names.length > 0 && <Note>Shows {names.join(" and ")}, whose LoRAs for clips come along.</Note>}
    </>
  );
}

/** The image a clip ends on. Not with cuts: H3 draws one path from the first frame to the last. */
function EndsOn({ start: from }: { start: Start }) {
  const start = from.state === "image" ? from.render : undefined;
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const { video } = recipe;
  const url = useThumb(video.end ?? "");
  const renders = useAtomValue(rendersAtom);
  const end = renders?.find((r) => r.id === video.end);
  const coming = useAtomValue(comingAtom).has(video.end ?? "");
  const put = (id: string | null) => setRecipe((r) => ({ ...r, video: { ...r.video, end: id } }));
  if (laterShots(video).length) return <Note>With cuts it cannot end on an image.</Note>;
  const turn = () => {
    setRecipe(turned);
    notify("Start and end turned round", {
      action: { label: "Undo", run: () => setRecipe((r) => unturned(r, recipe)) },
    });
  };
  const says = () => {
    if (!renders) return "Opening…";
    if (coming) return "It is still being made.";
    if (!end) return "The image it ended on was deleted.";
    if (from.state === "coming") return "Say under What happens how it gets there. One shot: no cuts.";
    if (!start) return "Now pick what it starts from, above.";
    const cut = endCut(start, end) ? " It is cut to the shape of the first." : "";
    return `Say under What happens how it gets there. One shot: no cuts.${cut}`;
  };
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-6 items-center justify-between">
        <Heading>Ends on</Heading>
        {start && end && (
          <Button variant="text" size="inline" onClick={turn} title="Start on this one and end on the other">
            ⇅ turn round
          </Button>
        )}
      </div>
      {video.end ? (
        <div className="flex items-center gap-3">
          <div className="size-16 shrink-0 border border-line bg-panel">
            {url && <img src={url} alt="" className="size-full object-cover" />}
          </div>
          <Note
            tone={(start && end) || coming || from.state === "coming" ? undefined : "warn"}
            className="min-w-0 flex-1"
          >
            {says()}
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

// References only where a recipe from before still has them: a person or a place is put into a picture first (Image mode), as H3
// tends to open a clip on a reference picture itself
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
  // a clip from face photos alone lists no references: the way back to them stays while this is open
  const [had, setHad] = useState(video.referenced);
  if (video.referenced && !had) setHad(true);
  const put = (id: string) =>
    setRecipe((r) => ({ ...r, video: { ...withReferences(unframed(r).video, false), start: id } }));
  const words = () =>
    setRecipe((r) => ({
      ...r,
      video: { ...withReferences(unframed(r).video, false), start: null, end: null },
    }));
  const referenced = (on: boolean) => setRecipe((r) => ({ ...r, video: withReferences(r.video, on) }));
  const waits = offered?.both_frames && endWaiting(video);
  const from = video.start || waits ? "image" : "words";
  const choose = (to: (typeof FROM)[number]["value"]) => {
    if (to === "references") return referenced(true);
    if (video.referenced)
      // all of the clip's settings as they were: leaving them also clears the start, the end and framed motion
      notify("Not from references any more", {
        action: { label: "Undo", run: () => setRecipe((r) => ({ ...r, video })) },
      });
    referenced(false);
    if (to === "words") words();
    else if (!video.start) {
      if (stage && isPicture(stage) && stage.id !== video.end) put(stage.id);
      else setPicking(true);
    }
  };
  return (
    <Section
      title="Starts from"
      tip="An image is the clip's first frame: it shows who and where, so only what moves and what is heard are written. From words, the people and the scene are described as for an image. For somebody from a photo, or a place from a picture, make the picture in Image mode first."
    >
      <Segmented
        value={video.referenced ? "references" : from}
        options={had || video.refs.length ? FROM : FROM.slice(0, 2)}
        onChange={choose}
      />
      {video.referenced && <References />}
      {start.state === "image" && (
        <Chosen render={start.render} onChange={() => setPicking(true)} onClear={words} />
      )}
      {start.state === "loading" && <Note>Opening…</Note>}
      {start.state === "coming" && <Note>The image it starts from is still being made.</Note>}
      {start.state === "gone" && (
        <div className="flex items-center gap-3">
          <Note tone="warn" className="min-w-0 flex-1">
            The image it started from was deleted.
          </Note>
          <Button onClick={words}>Use words</Button>
        </div>
      )}
      {!video.referenced && (start.state === "none" || start.state === "gone") && (
        <>
          {start.state === "none" && !waits && <Note tone="muted">Words alone. Or pick an image:</Note>}
          <ImageSource title="Start from" onPick={put} />
        </>
      )}
      {(waits || (offered?.both_frames && (start.state === "image" || start.state === "coming"))) && (
        <EndsOn start={start} />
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
