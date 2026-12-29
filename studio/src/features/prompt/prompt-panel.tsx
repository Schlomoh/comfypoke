// The prompt as the people in the picture and its scene. A tab is a person (or the scene), linked to a
// saved character (or scene) or new, and says which. Each row holds phrases, one idea each; a phrase
// can carry versions, and every version is its own render. The prompt underneath is what is sent. In Video mode what the
// clip starts from and what moves come first, and an image it starts from stands in for the people and the scene.
import { useAtom, useSetAtom } from "jotai";

import { CLIP, placeholderName, type Key } from "@/domain/people/cast";
import { inUse, newPerson } from "@/domain/recipe/recipe";
import type { RowId } from "@/domain/recipe/rows";
import { CastTabs } from "@/features/prompt/cast-tabs";
import { ClipPrompt } from "@/features/prompt/clip-prompt";
import { flash } from "@/features/prompt/flash";
import { PromptPreview } from "@/features/prompt/prompt-preview";
import { ClipRows, Rows } from "@/features/prompt/rows";
import { SceneBox } from "@/features/prompt/scene-box";
import { Shots } from "@/features/prompt/shots";
import { StartsFrom } from "@/features/prompt/starts-from";
import { castTabAtom, openAtom } from "@/features/prompt/state";
import { recipeAtom } from "@/state/studio";
import { Note } from "@/ui/text";

export function PromptPanel() {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const [tab, setTab] = useAtom(castTabAtom);
  const setOpen = useSetAtom(openAtom);
  // the tab as it can be shown: a Reuse can replace the people
  const key: Key =
    tab === "scene" || recipe.cast.some((c) => c.id === tab) ? (tab ?? recipe.cast[0].id) : recipe.cast[0].id;

  const addPerson = () => {
    const p = newPerson(placeholderName(recipe));
    setRecipe((r) => ({ ...r, cast: [...r.cast, p] }));
    setTab(p.id);
    requestAnimationFrame(() =>
      document.getElementById(`tab-${p.id}`)?.scrollIntoView({ inline: "nearest", block: "nearest" }),
    );
  };

  const uses = inUse(recipe);
  // the sheet always opens adding a new phrase; a tapped chip only brings its card into view
  const openRow = (at: Key, row: RowId, shown?: string) => {
    setOpen({ kind: "row", key: at, row, target: null });
    if (shown) setTimeout(() => flash(shown)); // a click's update has committed by then
  };
  const clip = uses.clip && (
    <>
      <StartsFrom />
      {uses.rows && <ClipRows onOpen={(row, shown) => openRow(CLIP, row, shown)} />}
      {uses.rows && <Shots />}
    </>
  );
  if (!uses.picture)
    return (
      <div>
        {clip}
        {uses.rows && (
          <Note className="border-b border-line px-4 py-3">
            The image already shows the people and the scene, so their rows are put away. They come back in
            Image mode, or when the clip starts from words.
          </Note>
        )}
        <ClipPrompt />
      </div>
    );

  return (
    <div>
      {clip}
      <SceneBox />
      <CastTabs
        active={key}
        onTab={(k) => (k === key ? setOpen({ kind: "link", key: k }) : setTab(k))}
        onMenu={() => setOpen({ kind: "link", key })}
        onAdd={addPerson}
      />
      <Rows
        tab={key}
        onOpen={(row, shown) => openRow(key, row, shown)}
        onTogether={(shown) => {
          setOpen({ kind: "together", target: null });
          if (shown) setTimeout(() => flash(shown));
        }}
      />
      {uses.clip ? <ClipPrompt /> : <PromptPreview />}
    </div>
  );
}
