// One sheet per row: its phrases to edit in the body, and the picker that adds in the footer under it.
import { useAtom, useAtomValue, useSetAtom } from "jotai";

import { usePresets } from "@/data/db/prompt-catalog";
import { moved } from "@/domain/looks/loras";
import { CLIP, nameOf, ownerOf, phrasesOf, rowDef, rowLens } from "@/domain/people/cast";
import { PhraseCard } from "@/features/prompt/phrase-card";
import { RowPicker } from "@/features/prompt/row-picker";
import { openAtom } from "@/features/prompt/state";
import { useClearEmptied } from "@/features/prompt/use-clear-emptied";
import { recipeAtom } from "@/state/studio";
import { useWide } from "@/ui/media";
import { Sheet } from "@/ui/modal";
import { Pane } from "@/ui/pane";
import { useReorder } from "@/ui/reorder";
import { Note } from "@/ui/text";

export function RowSheet() {
  const [open, setOpen] = useAtom(openAtom);
  const Shell = useWide() ? Pane : Sheet; // on a desktop, in the editor's column beside the image
  const recipe = useAtomValue(recipeAtom);
  const setRecipe = useSetAtom(recipeAtom);
  const presets = usePresets(); // read here, always mounted: the picker opens with your own presets already in place
  const clearEmptied = useClearEmptied();
  const setTarget = useSetAtom(openAtom);

  const at = open?.kind === "row" ? open : null;
  const shown = at && (at.key === CLIP || ownerOf(recipe, at.key)) ? at : null;
  const close = () => {
    if (at) clearEmptied(rowLens(at));
    setOpen(null);
  };
  const onTarget = (target: string | null) => setTarget((o) => (o?.kind === "row" ? { ...o, target } : o));

  const phrases = shown ? phrasesOf(recipe, shown) : [];
  const target = phrases.find((p) => p.id === shown?.target);
  const def = shown ? rowDef(shown.row) : null;
  // the prompt says a row's phrases in this order
  const { list, handle, row } = useReorder((from, to) => {
    if (shown) setRecipe((r) => rowLens(shown).edit(r, (xs) => moved(xs, from, to)));
  });

  return (
    <Shell
      open={!!shown}
      onClose={close}
      title={shown && def ? `${nameOf(recipe, shown.key)} · ${def.label}` : ""}
      footer={
        shown &&
        presets && (
          <RowPicker
            key={`${shown.key}:${shown.row}`}
            at={shown}
            phrases={phrases}
            target={target}
            presets={presets}
            onTarget={onTarget}
          />
        )
      }
    >
      {shown && def && phrases.length === 0 && (
        <Note>Nothing in {def.label} yet. Pick from below or type one.</Note>
      )}
      {shown && phrases.length > 0 && (
        <div ref={list} className="flex flex-col gap-px border border-line bg-line">
          {phrases.map((p, i) => (
            <PhraseCard
              key={p.id}
              lens={rowLens(shown)}
              phrase={p}
              index={i}
              picked={p.id === shown.target}
              onPick={onTarget}
              drag={phrases.length > 1 ? { handle, row: row(i) } : undefined}
            />
          ))}
        </div>
      )}
      {shown && phrases.length > 0 && (
        <Note>The box puts a phrase in the prompt or leaves it out; × removes it.</Note>
      )}
      {phrases.some((p) => p.versions.length) && (
        <Note>Each version is a separate render with the same seed; nothing else changes between them.</Note>
      )}
    </Shell>
  );
}
