// What the next Generate is set to, as one line in the dock: the look, the size, how many renders, what runs after
// each, and the library folder they go into; beside it, whether that is images or clips. A tap opens the Run sheet, where all of it is changed in one place.
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useState } from "react";

import { useSetups } from "@/data/db/setups";
import { useCatalog } from "@/data/queries";
import { modelName } from "@/domain/format";
import { byId, pathName, placed } from "@/domain/library/albums";
import { runsSaid } from "@/domain/recipe/batch";
import { LookList } from "@/features/model/look-sheet";
import { useSetup } from "@/features/model/use-setup";
import { ClipSections } from "@/features/run/clip";
import { FacePassSection } from "@/features/run/face-pass";
import { FinishSection } from "@/features/run/finish";
import { GpuSection, SeedsSection } from "@/features/run/seeds-sheet";
import { SizeSection } from "@/features/run/size";
import { UpscaleSection } from "@/features/run/upscale";
import { useClipSaid } from "@/features/run/use-clip-said";
import { useAlbumActions } from "@/state/albums";
import { allAlbumsAtom, recipeAtom, startAtom, tabAtom } from "@/state/studio";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Sheet } from "@/ui/modal";
import { Pressable } from "@/ui/pressable";
import { Section } from "@/ui/section";
import { Segmented } from "@/ui/segmented";
import { Note } from "@/ui/text";

const FLUSH = "px-0 last:border-b-0"; // a section inside a sheet, which has its own padding

/** An image's settings: what it is drawn with, its size, and what runs after it. */
function ImageSections({ onClose }: { onClose: () => void }) {
  const [recipe, setRecipe] = useAtom(recipeAtom);
  const setTab = useSetAtom(tabAtom);
  return (
    <>
      <Section title="Look" className={FLUSH}>
        <LookList />
        <Button
          onClick={() => {
            setTab("look");
            onClose();
          }}
        >
          Change the model or LoRAs in Look
        </Button>
      </Section>
      <SizeSection className={FLUSH} />
      <Section title="Draft" className={FLUSH}>
        <Checkbox
          on={recipe.draft}
          onChange={(draft) => setRecipe((r) => ({ ...r, draft }))}
          label="Render small and quick, to find a direction; make the good ones big from the image"
        />
      </Section>
    </>
  );
}

function RunSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { album, mode } = useAtomValue(recipeAtom);
  const albums = byId(useAtomValue(allAlbumsAtom));
  const { chooseWorkIn } = useAlbumActions();
  const start = useAtomValue(startAtom);
  const clip = mode === "video";
  const into = clip && start.state === "image" ? start.render.album : album; // a clip goes where its image is
  return (
    <Sheet open={open} onClose={onClose} title="Run">
      {clip ? <ClipSections className={FLUSH} /> : <ImageSections onClose={onClose} />}
      <SeedsSection className={FLUSH} />
      {!clip && (
        <>
          <FinishSection className={FLUSH} />
          <FacePassSection className={FLUSH} />
          <UpscaleSection className={FLUSH} />
        </>
      )}
      <GpuSection className={FLUSH} />
      <Section title="Folder" className={FLUSH}>
        {clip && start.state === "image" ? (
          <Note>With the image it starts from: {pathName(albums, into)}.</Note>
        ) : (
          <Button
            className="justify-between"
            onClick={chooseWorkIn}
            title="The library folder new renders go into"
          >
            <span className="truncate">{pathName(albums, into)}</span>
            <span aria-hidden className="text-faint">
              ›
            </span>
          </Button>
        )}
      </Section>
    </Sheet>
  );
}

const MODES = [
  { value: "image", label: "Image" },
  { value: "video", label: "Video" },
] as const;

/** What Generate makes. Not there when the deploy has no video model, unless it was left in Video mode. */
function ModeSwitch() {
  const [{ mode }, setRecipe] = useAtom(recipeAtom);
  if (!useCatalog().catalog.video && mode === "image") return null;
  return (
    <Segmented
      className="w-30 shrink-0"
      title="What Generate makes: each keeps its own settings"
      value={mode}
      options={MODES}
      onChange={(to) => setRecipe((r) => ({ ...r, mode: to }))}
    />
  );
}

export function RunLine() {
  const recipe = useAtomValue(recipeAtom);
  const [open, setOpen] = useState(false);
  const { current, from } = useSetup();
  const setups = useSetups();
  const finishing = recipe.finish && setups.find((s) => s.id === recipe.finish?.setup);
  const albums = byId(useAtomValue(allAlbumsAtom));
  const into = placed(albums, recipe.album);
  const look = current?.name ?? (from ? `${from.name}, changed` : modelName(recipe.unet));
  const clip = useClipSaid();
  const video = recipe.mode === "video";
  const imageParts = [
    look,
    `${recipe.aspect} · ${recipe.mp} MP`,
    runsSaid(recipe),
    recipe.draft && "draft",
    finishing && `finish ${finishing.name}`,
    recipe.facePass !== null && "face pass",
    recipe.upscale.auto && `upscale ${recipe.upscale.megapixels} MP`,
    into && `→ ${albums.get(into)?.name}`,
  ];
  const parts = (video ? [...clip, runsSaid(recipe)] : imageParts).filter(Boolean);
  return (
    <>
      <div className="flex items-center gap-2">
        <ModeSwitch />
        <Pressable
          onClick={() => setOpen(true)}
          title={
            video ? "Length, quality, shape and seeds" : "Look, size, seeds and what runs after each render"
          }
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 border border-line bg-bg px-3 hover:border-edge fine:min-h-8"
        >
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{parts.join(" · ")}</span>
          <span aria-hidden className="text-faint">
            ›
          </span>
        </Pressable>
      </div>
      <RunSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}
