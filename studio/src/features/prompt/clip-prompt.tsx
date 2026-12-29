// Everything H3 is given for the next clip, word for word: what the rows make of it, field by field, or the whole of it
// written by hand in their place.
import { useAtom, useAtomValue, useSetAtom } from "jotai";

import { useCatalog } from "@/data/queries";
import { runCount } from "@/domain/recipe/batch";
import { asWritten } from "@/domain/recipe/compose";
import { marking } from "@/domain/recipe/marked";
import { endOf, inUse } from "@/domain/recipe/recipe";
import { subjects } from "@/domain/recipe/references";
import { pictured, script, untold } from "@/domain/recipe/script";
import { copyPrompt } from "@/features/prompt/copy";
import { Marked } from "@/features/prompt/marked";
import { Wording } from "@/features/prompt/wording";
import { useTriggers } from "@/state/recipe";
import { layerAtom, recipeAtom, startAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Textarea } from "@/ui/field";
import { notify } from "@/ui/notify";
import { Heading, Note } from "@/ui/text";

/** One field of the prompt: its name set apart from what it says. */
function Field({ text }: { text: string }) {
  const [, name, said] = /^(\w+):\s(.*)$/s.exec(text) ?? [null, "", text];
  return (
    <span className="block whitespace-pre-line">
      {name && <span className="text-faint">{name}: </span>}
      <Marked text={said} />
    </span>
  );
}

type ByHandProps = { text: string; images: number; put: (written: string | null) => void };

function ByHand({ text, images, put }: ByHandProps) {
  const { missing: unsaid, unknown } = pictured(text, images);
  const missing = untold(text, useTriggers());
  return (
    <>
      <Textarea
        value={text}
        onChange={(e) => put(e.target.value)}
        rows={12}
        aria-label="The prompt, by hand"
        className="font-mono text-xs leading-relaxed"
      />
      {unsaid.length > 0 && (
        <Note tone="warn">It does not mention {unsaid.join(", ")}, which the clip is sent.</Note>
      )}
      {unknown.length > 0 && (
        <Note tone="warn">It speaks of {unknown.join(", ")}, and the clip is sent no such image.</Note>
      )}
      {missing.length > 0 && (
        <Note tone="warn">Not in it: {missing.join(", ")}, the trigger words of LoRAs that are on.</Note>
      )}
      <Note>
        Sent as it stands, with the rows put away. H3 was trained on these fields: keep their names. A cut is
        “[Shot 2] At 00:03.500, the camera cuts to…”.
      </Note>
    </>
  );
}

export function ClipPrompt() {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const triggers = useTriggers();
  const setLayer = useSetAtom(layerAtom);
  const fromImage = useAtomValue(startAtom).state === "image";
  const offered = useCatalog().catalog.video;
  const ends = endOf(recipe.video);
  const first = ends ? offered?.both_frames?.[recipe.video.seconds] : offered?.first_frame;
  const { written, referenced } = recipe.video;
  const images = referenced
    ? subjects(recipe, asWritten).pictures.length
    : Number(fromImage) + Number(!!ends);
  const put = (to: string | null) => setRecipe((r) => ({ ...r, video: { ...r.video, written: to } }));
  const text = script(recipe, triggers);
  const sent = fromImage && first ? `${first}\n\n${text}` : text;
  const back = () => {
    put(null);
    notify("The rows make the prompt again", { action: { label: "Undo", run: () => put(written) } });
  };
  return (
    <section className="flex flex-col gap-2 border-b border-line px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <Heading>What H3 reads · {sent.length} chars</Heading>
        <div className="flex gap-3">
          {runCount(recipe) > 1 && (
            <Button variant="text" onClick={() => setLayer("renders")}>
              each clip
            </Button>
          )}
          <Button variant="text" onClick={() => copyPrompt(sent)}>
            copy
          </Button>
          {written === null ? (
            <Button variant="text" onClick={() => put(text)}>
              write by hand
            </Button>
          ) : (
            <Button variant="text" onClick={back}>
              back to the rows
            </Button>
          )}
        </div>
      </div>
      {fromImage && first && written !== null && <Note mono>{first}</Note>}
      {written === null ? (
        <p className="flex flex-col gap-2 border border-line bg-bg p-2.5 font-mono text-xs leading-relaxed text-muted">
          {fromImage && first && <span className="text-faint">{first}</span>}
          {script(recipe, triggers, marking)
            .split("\n\n")
            .map((field) => (
              <Field key={field} text={field} />
            ))}
        </p>
      ) : (
        <ByHand text={written} images={images} put={put} />
      )}
      {inUse(recipe).picture && <Wording />}
    </section>
  );
}
