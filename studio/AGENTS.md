# The studio app

The phone app in `studio/` (React, Vite, TypeScript, Jotai, TanStack Query, Dexie). Its server half is
`comfy_modal/studio/` (see the root AGENTS.md). Read the rules first; the areas after them say where each part of
the app lives and why it works the way it does.

## Rules

- Layers, each importing only from the ones below it (lint enforces it):
  - `src/ui`: the primitives (Button, Chip, Segmented, Checkbox, fields, Modal and Sheet, Popover and Tip on the native
    Popover API, Note). The only place a raw `<button>`, `<input>` or `<dialog>` may appear. Style comes from their
    variants; a new look is a new variant, not classes restated at the call site.
  - `src/domain`: plain TypeScript, by subject. `recipe/` (the recipe, its rows, `compose.ts`, versions, `batch.ts`
    that turns versions and seeds into one job each), `presets/` (the catalog and the built-ins), `people/` (the cast,
    faces, outfits), `looks/` (setups, LoRAs, the model catalog), `library/` (renders, records, jobs, lineage, albums,
    the filter). Only what every subject uses sits at the top: `format.ts`, `parse.ts` (stored data), `password.ts`,
    `view.ts`. A new module goes in its subject's folder, its test beside it.
  - `src/data`: the API client (`api.ts`), TanStack Query (`queries.ts`), IndexedDB (`db/`).
  - `src/state`: Jotai atoms, one store per open workspace; the jobs runner; actions such as reuse, upscale, delete,
    step.
  - `src/features/*`: one folder per part of the screen.
  - `src/app`: the shell and layout. On a desktop a row's sheet opens over the editor's column instead of a modal
    (`ui/pane.tsx`), so the image stays in sight.
- Files stay under 250 lines and functions take at most 4 parameters (lint).
- The phone keeps everything in IndexedDB (`src/data/db/schema.ts`). A schema change is a new `db.version(n)`, never an
  edit of an old one, or existing phones lose their library.
- A workspace's records are sealed with its key (`src/data/crypto.ts`): new per-workspace data goes through
  `sealJson`/`sealBlob` and carries `ws`, never in the clear or in localStorage. WebCrypto cannot run inside a Dexie
  upgrade, so moving data between tables is a function like `migrate()`, run before the start screen.
- `npm --prefix studio run check` is type-check, type-aware oxlint and oxfmt; `run fix` applies what can be fixed.
  `npm --prefix studio test` runs vitest on the domain code.
- Try a change with `npm --prefix studio run dev:mock` (`tools/studio_mock.py`, a fake worker behind the real API; it
  keys off node classes and the roles in `_meta`). The access key is "mock".

## Talking to the server

- Images go to the studio once: `POST /api/images` returns a hash, and requests send `{"ref": hash}` instead of base64
  (`src/data/images.ts`). The studio keeps them in memory and answers 410 for one it lost, and the phone uploads it
  again; 412 means the image key was wrapped for an older deploy, and the phone fetches the new public key.
- `/api/mask`, `/api/faces`, `/api/areas` and `/api/body` are looks ahead of an edit and run outside stop-after. Every
  look goes through `lookAt` and keeps its stage by a key in `state/preview.ts`; every edit goes through `edit` in
  `state/jobs.ts`.

## Rendering

- The dock's run line (`features/run/run-line.tsx`) opens one Run sheet with the look, size, draft, seeds and what runs
  after each render. A render can have a finish pass: another setup over the whole image at a strength.
- A person's setup folds above their rows (`features/prompt/person-setup.tsx`, `ui/disclosure.tsx`). On a phone the
  stage is a strip in the Prompt and Look tabs (`stripTab`).
- `recipe.wording` says which sentences `compose.ts` makes. A recipe without 2 keeps the old ones to the letter, so that an
  old image can be made again; never change what it reads as. Whoever is in `scene.others` has no tab, so the largest face
  can be theirs: `toPlace` (`domain/people/face.ts`) asks for the side of the person a face photo or face pass is for.
- The camera (`domain/recipe/camera.ts`, `features/prompt/camera-sheet.tsx`) is phrases of Shot and Motion told by their
  text: one a group, in no field of its own, or several compared as versions of one phrase (`camera-row.ts`). Its texts
  say what is seen; a phone, a camera or a photographer that is named is drawn into the picture. A clip's moves
  (`camera-move.ts`) are in the words of MiniMax's guide.
- Enhance (`/api/enhance`, `graphs/enhance.py`) sends the MP4 sealed, as an image is. It doubles, then sharpens. An enhanced
  clip is recorded through `upscaleOf` with `Render.enhance`, and goes when the clip it came from is deleted.
- Continue (`/api/extend`, `graphs.part`, `domain/library/extend.ts`) sends a clip's MP4 the same way. A part meets a clip in its
  last or first 22 frames (`EDGE`, 17k + 5) and their sound, which H3 gets as a guide (`MiniMaxH3AddGuide`) and draws again;
  `StudioVideoJoin` cuts the repeat off. H3 draws the guided frames brighter by a varying amount and slightly off in place, so
  the node blends the last 4 and eases the colors over 24 (`_seam`): a plain cut flashes. A reminder (`reference`) makes it the
  graph from references, whose <Picture 1> is then that picture. The longer clip has all of it, so it stays when the one before
  is deleted; its record is the first clip's, each part with its own settings in `Render.continued`. An enhanced clip goes on
  from the one before Enhance, whose size and speed are H3's.
- A clip's later shots (`video.shots`, `domain/recipe/shots.ts`) become H3's timed cuts; the first shot is the rows', speech
  included. `endOf` says whether it ends on an image, whose line with the clip's real length the server writes
  (`graphs.both_frames`); an end can be picked before its start (`endWaiting`).
- The Scene box (`features/prompt/scene-box.tsx`) keeps `recipe.idea`; unsorted, `compose` sends it as it is. Sort it out
  asks Qwen3-VL (`/api/write`, `StudioTextOutput`, a sealed `text` event). `domain/recipe/sort.ts` has what it is told and
  does not trust the answer: a phrase not made of the idea's words is dropped, and what found no place is shown.
- An empty workspace's stage offers an example recipe (`domain/recipe/example.ts`); a batch can be seen all at once on
  the stage to mark the best (`features/stage/compare.tsx`).
- Upscales are `graphs.upscale` (workflow 03's SeedVR2 chain, with an optional img2img retouch first); the image
  arrives in the prompt as base64 through `comfy_nodes/studio_image`, as every image a graph takes does.
- A person's face photo (`data/db/faces.ts`, sealed) gets into a render in one of two ways (`recipe.likeness`): as `person` it
  is drawn in (`graphs._pictured`: Krea 2 Identity Edit V2), as `reference` a head swap puts it on after the render or repaint
  (`graphs._headswap`: the BFS LoRA). Both go through comfyui-krea2edit; one face per render, Krea 2 only.
  `domain/recipe/pictures.ts` decides which: nothing tells whose a drawn-in face is, so with several people it is swapped on. In a
  picture (`recipe.place`) it is never swapped, and no face pass runs: both take a face that can be of somebody there already.
- `recipe.place`, a render's id, is the picture a render is set in (`place`). The model patched with pictures is for that one
  sampling: a finish or face pass after it is of another size and goes on with the bare one.
- A face photo is cut out of any picture, of the library or the device (`features/frame/face-crop.tsx`), and only the cut
  is kept. The square leaves room around the face: the swap takes the head, and the face finder misses a face that fills
  its picture. `FrameView` and `domain/library/frame.ts` are the frame itself, a layer without the viewer's swipes.

- Reframe (`features/frame/reframe.tsx`, `domain/library/reframe.ts`) cuts the frame out on the phone and sends only that,
  black past the edges with a second picture white there (`data/frame.ts`), to `/api/reframe` (`graphs/reframe.py`). `framed`
  and the 0.9 in `workOn` say again what the server does. A reframed picture (`Render.reframe`) is its own work: it stays when
  its source is deleted. No pass goes over it unless a change is asked for: a light one was enough to change the faces.
- A clip's start is framed there too, with where its camera ends (`domain/library/pair.ts`, `makePair` in `state/reframe.ts`; what it writes into Motion and its Undo: `domain/recipe/framed-motion.ts`). The
  second frame is words (`moveTo`), and a picture only to land on: both cut from one still are one moment, and people went back to
  the same pose. A job's id is its render's, so the recipe names it at once and `comingAtom` tells one being made from one deleted.
- In a clip the looks are called videos (`filmed` in `camera.ts`), a compared one too: the rows, and an image's prompt, keep
  their words. What an image shows is not said of it from its recipe: a crop, a repaint or a change shows something else.

## Looks and LoRAs

- Looks (`domain/looks/setup.ts`, Dexie table `setups`; "setup" in code) are the Look tab (model, family, steps, CFG
  and the stack's own LoRAs) saved under a name, shared by all workspaces, managed from the Look tab's head
  (`model/look-sheet.tsx`) and picked per pass.
- A LoRA in the stack belongs to the look or to a saved character in the cast (`StackLora.from`, the character's
  `loras[family]`). Its row's tag gives it to another in its place (`reassign` in `domain/looks/loras.ts`, applied by
  `useCastLoras` once the characters are written).
- Everything that shows or changes a stack takes it from `useStack` (`state/stacks.ts`): its LoRAs, its family and
  whose characters bring theirs.

- "Download a model" (`features/model/download-sheet.tsx`, `data/downloads.ts`) looks a link up and starts its download on Modal,
  which the app only follows. A LoRA's trigger words and family are noted as it starts, under the name the server gives it.

## Presets

- Presets are a catalog the person owns (`domain/presets/prompt-catalog.ts`, Dexie tables `subs` and `chunks`, shared
  and in the clear). The built-ins in `domain/presets/` are seeded once and new ones arrive through `syncBuiltIns`
  (`domain/presets/built-ins.ts`); a removed one is remembered in `meta` and stays gone.
- A built-in changed in a release is a line in `domain/presets/revisions.ts`, never a bare edit of its text: devices
  that seeded it follow the change only where the person left it as it was.
- Every edit is a pure function of the catalog, written as its difference by `editPresets`, which returns the Undo. The
  picker's "edit" moves or removes a preset; "arrange subcategories" reorders, renames (onto another's name merges),
  deletes, adds and resets a row.

## Editing

- Edits happen in the Edit tab (`features/edit`) on the image the stage shows. A People/Repaint choice
  (`editAtom.mode`) picks the chain.
- The mask is made from the bar under the stage (`mask-tools.tsx`: brush, eraser, tap, find, invert, clear) and built
  on the phone as steps (`edit/mask.ts`, listed and removable in `mask-summary.tsx`): areas SAM 3.1 found through
  `/api/mask` (`graphs.mask`, white on black) by words (`use-find.ts`) or tapped points (`use-taps.ts`), brush and
  eraser strokes, invert, clear. It is sent exactly as shown, so the server runs no SAM of its own for an edit.
- Every mask is kept by a key (`maskKey` in `edit/state.ts`): the image's own for Repaint, `<render id>:<face>` for a
  person. The bar's tools, taps, finds and the mask list edit whichever key is current (`use-mask-key.ts`: the selected
  person in People).
- The masks, the people found and their fitted bodies are kept per image (`edit/keep.ts`, Dexie table `edits`, sealed),
  read when the image first comes on the stage; the tab's choices are kept with the workspace. People looks for faces by
  itself only after that read.
- Repaint is `graphs.inpaint`: dressing's chain with no body, Z-Image's inpainting controlnet drawing the words (the
  person's Who, Look and Wearing after them), and a picked look finishing it lightly. No edit uses LanPaint: Krea 2
  through it at full strength drew objects into plain skin. A crop of 1.5x the mask let the whole picture's prompt be
  drawn into a small area, so the crop is 3x.
- The stage stays on the source: results land in its lineage (`edit/edit-lineage.tsx`, from `Job.source`; a tap on one
  edits it), a finished job never takes the stage, and an image without a mask can take its source's. "before" (or C
  held) shows the source under the mask (`peekAtom`). The passes are chips (`edit/passes.tsx`).
- Outfits are a person's Wearing row of the Prompt tab (`domain/people/outfits.ts`). Versions go side by side
  (`sideBySide`), one render per version, each `editAtom.takes` times with its own seed. Who and Look go into the
  prompt, never Doing (`portrait` in `compose.ts`, switch `editAtom.portrait`).

## People

- People (`edit/people/`) works on everyone at once. `/api/faces` (`graphs.faces`, StudioFaceLabels) finds every face
  and guesses whose it is by face photo, then by side (`comfy_nodes/studio_face/assign.py`), as one sealed label image
  the phone reads (`facesOf` in `domain/people/people.ts`). The faces are outlined on the stage in each person's color,
  and each gets a card: who, a new outfit over a part ("all clothes" and the like), its face redrawn (off to start).
- A dressed person's card has two steps, each run only when asked for and seen before it is used:
  - Their area (required: Dress stays off without one), found by "find area" (`/api/areas`, `graphs.areas`: SAM's find
    by words cut to their silhouette, SAM with their RT-DETR box and no words, `StudioPersonBox`; `use-areas.ts`) as
    the first step of their mask, to edit, or painted.
  - Their body (optional), fitted by "fit body" (`/api/body`, `graphs.body`: SAM 3D Body for their box, as depth,
    `use-body.ts`), kept in `bodiesAtom` and drawn under the masks.
- `/api/people` (`graphs.people`) sends it all as one render: each dressed person over their mask as shown, held to
  their depth when sent, by workflow 08's chain (`_dressed`: the depth into Z-Image's Fun Controlnet at the hold, then
  optionally a plain light finish). The server finds and fits nothing for it. Then each face picked gets the face pass
  with its own words and LoRAs (`facePerson` in `domain/people/face.ts`).

## Library

- The library shows stacks, an image and everything made from it (`domain/library/lineage.ts`), grouped by the
  Generate that made them; a batch of several is a `Band` of its own. Swipes and arrows go through each stack's
  `trail`: depth first, or only its bests once any are marked.
- Images are grouped in folders, called albums in the code (`domain/library/albums.ts`, Dexie table `albums`, sealed)
  because folder already means the directory Save writes to (`data/folder.ts`). An image names its album in
  `Render.album`; a stack moves as one (`moving`), an edit or upscale inherits its source's album, and a new render
  goes into the recipe's `album`, the one worked in, carried as `JobMeta.album`. Deleting an album moves what it held
  up a level.
- The library browses one album at a time or everything (`domain/library/library-filter.ts`, with ★ and a character on
  top). Arrows and swipes step through the albums inside the one browsed before its own images, each
  album's own albums first, as their tiles come first (`inStepOrder`, `sequenceAtom`); "into folders" switches that off. Every "move to" opens the one picker (`albumPickAtom`, `features/albums/album-picker.tsx`).
- Keep outfit (a dressed image's ⋯) and Lookbook (the selection) are in `features/library`.

## Clips

- A clip is a render whose `video` says what it was asked for. Its first frame is its image, so tiles, folders and lineage
  treat it like any other; its MP4 is in the `videos` table. Both arrive sealed in one job, and both must be there to save it.
- What needs a still image (Edit, Upscale, the face match) asks `isPicture` first. A clip links to the image it started from,
  and stays when that is deleted.
- Video mode has a panel of its own (`features/prompt/clip-panel.tsx`): one list that asks for each thing once, whatever part of
  the recipe keeps it. What happens is Motion, everyone's Doing and Together (`domain/people/happens.ts`), the camera Shot's
  and Motion's phrases, and a reference is with its person or the place (`references.tsx`). The recipe and prompt know nothing of it.
- "Starts from" is words or an image (its first frame). References are offered only in a recipe that has them, from before
  Image mode took people and places from pictures: `video.referenced` with `video.refs`, and everyone in the
  cast with a face photo. `domain/recipe/references.ts` numbers the images; its order is the order they are sent in
  (`state/generate-clip.ts`), so nothing else may count them. Each way keeps its own checkpoint (`checkpointOf`).
- Clips play through `features/stage/render-view.tsx` wherever a render is shown large. `ui/use-player.ts` decides when: never
  while the images are hidden (H) or another view plays the same one.
