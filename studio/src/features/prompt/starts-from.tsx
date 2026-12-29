// Video mode's first question: the image the clip starts from, or words alone. Set from here, or by Animate on any image.
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useRef, useState } from "react";

import { addPhoto, useThumb } from "@/data/db/renders";
import { useSaved } from "@/data/db/saved";
import { useSpace } from "@/data/db/space";
import { describe, errorText } from "@/domain/format";
import { isPicture, type Render } from "@/domain/library/render";
import { inUse } from "@/domain/recipe/recipe";
import { KEEP } from "@/domain/recipe/script";
import { Thumb } from "@/features/library/thumb";
import { useClipStack } from "@/state/stacks";
import { recipeAtom, rendersAtom, stageAtom, startAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Input, LineArea } from "@/ui/field";
import { Sheet } from "@/ui/modal";
import { notify } from "@/ui/notify";
import { Section } from "@/ui/section";
import { Heading, Note } from "@/ui/text";

const PAGE = 60; // each tile is decrypted as it shows

function LibraryPicker({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (r: Render) => void;
}) {
  const images = (useAtomValue(rendersAtom) ?? []).filter(isPicture);
  const [shown, setShown] = useState(PAGE);
  return (
    <Sheet open={open} onClose={onClose} title="Start from">
      {images.length === 0 && <Note>No images in this workspace yet.</Note>}
      <div className="grid grid-cols-3 gap-px sm:grid-cols-4">
        {open &&
          images.slice(0, shown).map((r) => <Thumb key={r.id} render={r} active={false} onSelect={onPick} />)}
      </div>
      {images.length > shown && (
        <Button onClick={() => setShown(shown + PAGE)}>Show more of {images.length}</Button>
      )}
    </Sheet>
  );
}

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

export function StartsFrom() {
  const start = useAtomValue(startAtom);
  const stage = useAtomValue(stageAtom).render;
  const setRecipe = useSetAtom(recipeAtom);
  const space = useSpace();
  const [picking, setPicking] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const put = (id: string | null) => setRecipe((r) => ({ ...r, video: { ...r.video, start: id } }));
  const upload = (f: File) =>
    addPhoto(space, f).then(
      (r) => put(r.id),
      (e: unknown) => notify(`Could not read that photo: ${errorText(e)}`, { bad: true }),
    );
  return (
    <Section
      title="Starts from"
      tip="The clip's first frame. From an image, the picture shows who and where, so only Motion and Sound are written. From words, the people and the scene are described as for an image."
    >
      {start.state === "image" && (
        <Chosen render={start.render} onChange={() => setPicking(true)} onClear={() => put(null)} />
      )}
      {start.state === "loading" && <Note>Opening…</Note>}
      {start.state === "gone" && (
        <div className="flex items-center gap-3">
          <Note tone="warn" className="min-w-0 flex-1">
            The image it started from was deleted.
          </Note>
          <Button onClick={() => put(null)}>Use words</Button>
        </div>
      )}
      {(start.state === "none" || start.state === "gone") && (
        <>
          {start.state === "none" && <Note tone="muted">Words alone. Or pick an image:</Note>}
          <div className="flex flex-wrap gap-2">
            {stage && isPicture(stage) && <Button onClick={() => put(stage.id)}>On the stage</Button>}
            <Button onClick={() => setPicking(true)}>Library</Button>
            <Button onClick={() => file.current?.click()}>Photo</Button>
          </div>
        </>
      )}
      <Input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void upload(f);
        }}
      />
      <LibraryPicker
        open={picking}
        onClose={() => setPicking(false)}
        onPick={(r) => {
          put(r.id);
          setPicking(false);
        }}
      />
    </Section>
  );
}
