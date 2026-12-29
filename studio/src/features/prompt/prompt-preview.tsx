// The prompt as it will be sent, with the phrases that vary shown with all their versions.
import { useAtomValue, useSetAtom } from "jotai";

import { runCount } from "@/domain/recipe/batch";
import { compose, soundOf } from "@/domain/recipe/compose";
import { inUse } from "@/domain/recipe/recipe";
import { useTriggers } from "@/state/recipe";
import { layerAtom, recipeAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { notify } from "@/ui/notify";
import { Heading, Note } from "@/ui/text";

const OPEN = "\u0001";
const CLOSE = "\u0002";

function copy(text: string) {
  navigator.clipboard?.writeText(text).then(
    () => notify("Prompt copied"),
    () => notify("Could not copy the prompt", { bad: true }),
  );
}

export function PromptPreview() {
  const recipe = useAtomValue(recipeAtom);
  const triggers = useTriggers();
  const setLayer = useSetAtom(layerAtom);
  const many = runCount(recipe) > 1; // versions or seeds: the list of every render is worth opening
  // the varied phrases inline with all their versions, marked so they can be drawn apart
  const marked = compose(recipe, triggers, (p) =>
    p.versions.length ? `${OPEN}${[p.t, ...p.versions].join(" / ")}${CLOSE}` : p.t,
  );
  const plain = compose(recipe, triggers);
  const sound = soundOf(recipe);
  const clip = recipe.mode === "video";
  return (
    <section className="flex flex-col gap-2 border-b border-line px-4 py-4">
      <div className="flex items-center justify-between gap-2">
        <Heading>Prompt · {plain.length} chars</Heading>
        {many ? (
          <Button variant="text" onClick={() => setLayer("renders")} className="underline underline-offset-4">
            see each render
          </Button>
        ) : (
          <Button variant="text" disabled={!plain} onClick={() => copy(plain)}>
            copy
          </Button>
        )}
      </div>
      <p className="min-h-10 border border-line bg-bg p-2.5 font-mono text-xs leading-relaxed text-muted">
        {plain
          ? marked.split(new RegExp(`(${OPEN}[^${CLOSE}]*${CLOSE})`)).map((part, i) =>
              part.startsWith(OPEN) ? (
                // oxlint-disable-next-line react/no-array-index-key -- the parts of one string, in order; nothing reorders them
                <span key={i} className="bg-accent/15 text-accent">
                  [{part.slice(1, -1)}]
                </span>
              ) : (
                part
              ),
            )
          : "Add a phrase to a row to build the prompt."}
      </p>
      {clip && <Note>Sound: {sound || "what fits the scene, as nothing is written."}</Note>}
      {(triggers.lead.length > 0 || Object.keys(triggers.of).length > 0) && (
        <Note>
          {triggers.lead.length > 0 && "Starts with the trigger words of the active LoRAs. "}
          {Object.keys(triggers.of).length > 0 &&
            (inUse(recipe).picture
              ? "A character's LoRA trigger opens that person's description."
              : "The characters' LoRA triggers lead too, as nobody is described.")}
        </Note>
      )}
    </section>
  );
}
