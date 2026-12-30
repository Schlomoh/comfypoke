// The Scene box: an idea in one's own words. Sort it out has a small model on the worker put it into the rows below
// (domain/recipe/sort.ts); left in the box, it is sent as it is.
import { useAtom, useStore } from "jotai";
import { useState } from "react";

import { Locked } from "@/data/api";
import { useSaved } from "@/data/db/saved";
import { useSpace } from "@/data/db/space";
import { lockApp, useGpu } from "@/data/queries";
import { errorText } from "@/domain/format";
import { asSaved, isPlaceholder } from "@/domain/people/cast";
import { inUse } from "@/domain/recipe/recipe";
import { instructions, placeSorted, readSorted } from "@/domain/recipe/sort";
import { setStage, useStage, written } from "@/state/preview";
import { missedAtom, recipeAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { LineArea } from "@/ui/field";
import { notify } from "@/ui/notify";
import { Heading, Note } from "@/ui/text";

const LOOK = "write:idea";

/** A person called as a saved character is, and not linked to it: one tap has them be that one, with what is written kept.
 * Not by itself, as Will and Rose are words too. */
function SavedNames() {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const saved = useSaved().filter((s) => s.kind === "person");
  return recipe.cast.flatMap((c) => {
    const s = c.savedId ? undefined : saved.find((x) => x.name === c.name);
    return s
      ? [
          <Button key={c.id} onClick={() => setRecipe((r) => asSaved(r, c.id, s))} className="self-start">
            Use your saved {s.name}
          </Button>,
        ]
      : [];
  });
}

export function SceneBox({ title = "Scene, in your words" }: { title?: string }) {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const store = useStore();
  const space = useSpace();
  const saved = useSaved();
  const { gpu } = useGpu();
  const busy = useStage(LOOK);
  const [missed, setMissed] = useAtom(missedAtom);
  const [error, setError] = useState("");
  const idea = recipe.idea ?? "";

  const sort = async () => {
    setError("");
    setMissed([]);
    setStage(LOOK, "queued");
    try {
      const named = [...recipe.cast, ...saved.filter((s) => s.kind === "person")].filter(
        (p) => !isPlaceholder(p.name) && idea.toLowerCase().includes(p.name.trim().toLowerCase()),
      );
      const names = [
        ...new Map(named.map((p) => [p.name, { name: p.name, gender: p.gender ?? "person" }])).values(),
      ];
      const ask = { instructions: instructions(names, inUse(recipe).clip), text: idea.trim() };
      const sorted = readSorted(await written(space, ask, (s) => setStage(LOOK, s)), idea, names);
      if (!sorted)
        throw new Error(
          "the answer could not be read; nothing was changed. Try again, or say it another way",
        );
      const before = store.get(recipeAtom);
      if (before.idea !== idea)
        throw new Error("another recipe was opened meanwhile, so nothing was changed");
      const { recipe: after, missing } = placeSorted(before, idea, sorted);
      setRecipe(after);
      setMissed(missing);
      notify("Sorted into the rows below", {
        action: {
          label: "Undo",
          // what was changed since is not thrown away with it
          run: () => {
            if (store.get(recipeAtom) !== after) return notify("The recipe was changed since, so it stays.");
            setRecipe(before);
            setMissed([]);
          },
        },
      });
    } catch (e) {
      if (e instanceof Locked) lockApp();
      else setError(errorText(e));
    } finally {
      setStage(LOOK, null);
    }
  };

  return (
    <section className="flex flex-col gap-2 border-b border-line px-4 py-3">
      <Heading>{title}</Heading>
      <LineArea
        value={idea}
        onText={(t) => {
          setMissed([]);
          setRecipe((r) => ({ ...r, idea: t }));
        }}
        disabled={!!busy}
        maxLength={2000}
        aria-label="The scene in your words"
        placeholder="Mia laughs with two friends on a night bus, a tired man asleep behind them, filmed on a phone"
        className="min-h-20"
      />
      {idea.trim() && (
        <div className="flex items-center gap-3">
          <Button onClick={() => void sort()} disabled={!!busy}>
            {busy ? "Sorting…" : "Sort it out"}
          </Button>
          <Note className="min-w-0 flex-1">
            {gpu?.booted || busy
              ? "Puts it into the rows below. Or leave it: it is sent as it is."
              : "Wakes the GPU, which takes about a minute. Or leave it: it is sent as it is."}
          </Note>
        </div>
      )}
      {error && <Note tone="warn">{error}</Note>}
      <SavedNames />
      {missed.length > 0 && <Note tone="warn">Found no place for: {missed.join(", ")}.</Note>}
    </section>
  );
}
