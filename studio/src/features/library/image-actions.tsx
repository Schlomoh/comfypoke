// What can be done with one image, the same under the stage and in the viewer: the two or three things its kind is for,
// labeled, and the rest in a menu under "⋯"; the settings it was made with are in the viewer's info. Upscale is always the first: the same
// picture, bigger. A draft's second is Re-render (full size, same seed), anything else's is Edit.
import { useAtomValue, useSetAtom } from "jotai";
import { useState } from "react";

import { useSpace } from "@/data/db/space";
import { useCatalog } from "@/data/queries";
import { clipBefore } from "@/domain/library/extend";
import { isPicture, pictureBehind, type Render } from "@/domain/library/render";
import { BestButton } from "@/features/library/best-button";
import { saveImage } from "@/features/library/files";
import { keepOutfit, outfitOf } from "@/features/library/keep-outfit";
import { useImageActions } from "@/state/actions";
import { useAlbumActions } from "@/state/albums";
import { useGenerate } from "@/state/generate";
import { continueAtom, recipeAtom, reframeAtom, rendersAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { cn } from "@/ui/cn";
import { MenuItem, Popover } from "@/ui/popover";
import { Note } from "@/ui/text";

/** Render a draft again at the dock's size with the same seed: sharper than an upscale, though the composition may
 * shift. An upscale keeps the picture exactly. */
function Rerender({ render, className }: { render: Render; className?: string }) {
  const { rerender, sending } = useGenerate();
  return (
    <Button
      className={className}
      disabled={sending || !render.recipe}
      onClick={() => void rerender(render)}
      title="Render it again at full size with the same seed: sharper, the composition may shift"
    >
      Re-render
    </Button>
  );
}

/** Upscale asks first: it is a GPU job of its own, and the size and touch-up come from the dock, out of sight here. */
function UpscaleConfirm({ render, className }: { render: Render; className?: string }) {
  const { upscaleMany } = useImageActions();
  const { megapixels, prompt } = useAtomValue(recipeAtom).upscale;
  return (
    <Popover
      trigger="Upscale"
      align="start"
      role="dialog"
      data-upscale
      className={className}
      title="Upscale: this picture exactly, bigger (U)"
    >
      <p className="line-clamp-4 px-3 py-2 text-xs text-muted">
        This picture at {megapixels} MP
        {prompt.trim() ? `, touched up: “${prompt.trim()}”` : ", as it is"}. Its size and touch-up are set in
        the Run sheet, under Upscale.
      </p>
      <MenuItem onClick={() => void upscaleMany([render])} className="text-ink">
        Upscale
      </MenuItem>
      <MenuItem>Cancel</MenuItem>
    </Popover>
  );
}

function More({ render }: { render: Render }) {
  const space = useSpace();
  const { reuse, edit, endOn, refer, setIn, upscaleMany, remove } = useImageActions();
  const { video, pictures } = useCatalog().catalog;
  const setReframe = useSetAtom(reframeAtom);
  const behind = pictureBehind(render, useAtomValue(rendersAtom) ?? []);
  const { megapixels, prompt } = useAtomValue(recipeAtom).upscale;
  const touch = prompt.trim() ? `, touched up: “${prompt.trim()}”` : "";
  const upscale = () =>
    confirm(`Upscale this picture to ${megapixels} MP${touch}?`) && void upscaleMany([render]);
  const { moveTo } = useAlbumActions();
  return (
    <Popover trigger="⋯" aria-label="More: move, reuse, save, delete" className="w-12 shrink-0">
      {video && isPicture(render) && (
        <MenuItem onClick={upscale} className="sm:hidden">
          Upscale to {megapixels} MP…
        </MenuItem>
      )}
      {video?.both_frames && isPicture(render) && (
        <MenuItem onClick={() => endOn(render)}>End a clip on this</MenuItem>
      )}
      {pictures && isPicture(render) && (
        <MenuItem onClick={() => setIn(render)}>Set a picture in this</MenuItem>
      )}
      {video?.references && isPicture(render) && (
        <MenuItem onClick={() => refer(render)}>Use as reference in a clip</MenuItem>
      )}
      {isPicture(render) && <MenuItem onClick={() => setReframe({ id: render.id })}>Reframe…</MenuItem>}
      <MenuItem onClick={() => moveTo([render])}>Move to folder…</MenuItem>
      <MenuItem onClick={() => reuse(render)} disabled={!!render.uploaded}>
        Reuse settings
      </MenuItem>
      <MenuItem onClick={() => void saveImage(space, render)}>Save to device</MenuItem>
      {behind && render.video && (
        <MenuItem onClick={() => edit(render)}>Edit the image it started from</MenuItem>
      )}
      {render.draft && <MenuItem onClick={() => edit(render)}>Edit</MenuItem>}
      {outfitOf(render) && <MenuItem onClick={() => void keepOutfit(space, render)}>Keep outfit</MenuItem>}
      <MenuItem onClick={() => void remove(render)} className="text-bad">
        Delete
      </MenuItem>
    </Popover>
  );
}

/** Enhance asks first, as Upscale does: which of the two, on what is a GPU job of its own. */
function EnhanceConfirm({ render, className }: { render: Render; className?: string }) {
  const { enhance } = useImageActions();
  const [sharper, setSharper] = useState(true);
  const [smoother, setSmoother] = useState(false);
  const upTo = useCatalog().catalog.video?.enhance_both;
  const heavy = sharper && smoother && !!upTo && !!render.video && render.video.seconds > upTo;
  return (
    <Popover
      trigger="Enhance"
      align="start"
      role="dialog"
      data-upscale
      className={className}
      title="Enhance: this clip, sharper or smoother (U)"
    >
      <div className="flex flex-col gap-2 px-3 py-2">
        <Checkbox on={sharper} onChange={setSharper} label="Sharper: 1080p" />
        <Checkbox on={smoother} onChange={setSmoother} label="Smoother: 48 frames a second" />
        {heavy && <Note tone="warn">Both at once go up to {upTo} s: pick one.</Note>}
        <Note>About 15 s of GPU for 5 s. Film runs at 24; 48 can look like video. This clip stays.</Note>
      </div>
      <MenuItem
        disabled={(!sharper && !smoother) || heavy}
        onClick={() => void enhance(render, { sharper, smoother })}
        className="text-ink"
      >
        Enhance
      </MenuItem>
      <MenuItem>Cancel</MenuItem>
    </Popover>
  );
}

/** A clip goes on, is saved, or made sharper and smoother; one that was is as good as it gets. */
function ClipActions({ render, className }: { render: Render; className?: string }) {
  const space = useSpace();
  const { video } = useCatalog().catalog;
  const goOn = useSetAtom(continueAtom);
  const goes = !!clipBefore(render, useAtomValue(rendersAtom) ?? []); // not once the clip an enhanced one was made of is gone
  return (
    <>
      <BestButton render={render} className="w-12 shrink-0" />
      {video?.enhance && !render.enhance && <EnhanceConfirm render={render} className={className} />}
      {video?.extend && goes && (
        <Button
          className={className}
          onClick={() => goOn(render.id)}
          title="A longer clip: another part after this one or before it, also to or from a picture or another clip"
        >
          Continue
        </Button>
      )}
      <Button className={className} onClick={() => void saveImage(space, render)} title="Save the clip (S)">
        Save
      </Button>
      <More render={render} />
    </>
  );
}

/** `fill`: the buttons share the row's width (a phone, the viewer). */
export function ImageActions({ render, fill }: { render: Render; fill?: boolean }) {
  const { edit, animate } = useImageActions();
  const { video } = useCatalog().catalog;
  const wide = cn(fill && "min-w-0 flex-1");
  if (!isPicture(render)) return <ClipActions render={render} className={wide} />;
  return (
    <>
      <BestButton render={render} className="w-12 shrink-0" />
      {/* on a phone Animate takes its place, and it moves into the menu */}
      <UpscaleConfirm render={render} className={cn(wide, video && "max-sm:hidden")} />
      {video && (
        <Button className={wide} onClick={() => animate(render)} title="Make a clip that starts from it (A)">
          Animate
        </Button>
      )}
      {render.draft ? (
        <Rerender render={render} className={wide} />
      ) : (
        <Button
          className={wide}
          onClick={() => edit(render)}
          title="Edit it on the stage: find, paint, dress or repaint (E)"
        >
          Edit
        </Button>
      )}
      <More render={render} />
    </>
  );
}
