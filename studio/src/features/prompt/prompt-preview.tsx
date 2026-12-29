// An image's prompt as it will be sent (a clip's is clip-prompt.tsx), with the phrases that vary shown with all their versions.
import { useAtomValue, useSetAtom } from "jotai";

import { runCount } from "@/domain/recipe/batch";
import { compose } from "@/domain/recipe/compose";
import { marking } from "@/domain/recipe/marked";
import { copyPrompt } from "@/features/prompt/copy";
import { Marked } from "@/features/prompt/marked";
import { Wording } from "@/features/prompt/wording";
import { useTriggers } from "@/state/recipe";
import { layerAtom, recipeAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Heading, Note } from "@/ui/text";

export function PromptPreview() {
  const recipe = useAtomValue(recipeAtom);
  const triggers = useTriggers();
  const setLayer = useSetAtom(layerAtom);
  const many = runCount(recipe) > 1; // versions or seeds: the list of every render is worth opening
  const plain = compose(recipe, triggers);
  return (
    <section className="flex flex-col gap-2 border-b border-line px-4 py-4">
      <div className="flex items-center justify-between gap-2">
        <Heading>Prompt · {plain.length} chars</Heading>
        {many ? (
          <Button variant="text" onClick={() => setLayer("renders")} className="underline underline-offset-4">
            see each render
          </Button>
        ) : (
          <Button variant="text" disabled={!plain} onClick={() => copyPrompt(plain)}>
            copy
          </Button>
        )}
      </div>
      <p className="min-h-10 border border-line bg-bg p-2.5 font-mono text-xs leading-relaxed text-muted">
        {plain ? (
          <Marked text={compose(recipe, triggers, marking)} />
        ) : (
          "Add a phrase to a row to build the prompt."
        )}
      </p>
      <Wording />
      {(triggers.lead.length > 0 || Object.keys(triggers.of).length > 0) && (
        <Note>
          {triggers.lead.length > 0 && "Starts with the trigger words of the active LoRAs. "}
          {Object.keys(triggers.of).length > 0 &&
            "A character's LoRA trigger opens that person's description."}
        </Note>
      )}
    </section>
  );
}
