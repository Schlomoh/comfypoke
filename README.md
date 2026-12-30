# comfypoke

![comfypoke-banner](assets/github-comfypoke-banner.webp)

ComfyUI on Modal. The GPU sleeps while you build the graph, and nothing about the box is locked
down: any node pack from the registry, your own LoRAs, your own models, your own Modal account.

A GUI that is always up and a GPU you poke awake, which naps when you are done.

ComfyUI split across two [Modal](https://modal.com) containers. A CPU container runs the full GUI
around the clock, at CPU pricing. A GPU container starts when a prompt is queued, renders it, and
stops itself after 5 idle minutes. Models, workflows and output files persist across restarts on
three Modal volumes.

The GUI shows the GPU worker's state, an idle countdown, a running cost estimate and the month's
remaining Modal credits, with buttons to wake it early, keep it warm for a set time, or stop it.
Eleven workflows ship by default: Z-Image-Turbo, FLUX.2 klein and Krea 2 (Turbo and RAW) for text to
image, Krea 2 style reference, masked edit and outfit swap (with and without the pose held), a
Z-Image outfit swap with the body pinned, a SeedVR2 upscale, and MiniMax H3 image to video.

## How it works

```
browser ── https ──▶ UI container (CPU, ComfyUI GUI)
                        │  relays each prompt
                        ▼
                     Worker container (GPU, headless ComfyUI)
                        │  streams progress, previews, results back
        volumes:  models (downloads + your LoRAs)   io (input, output, previews)   data (saved workflows, settings)
```

The UI container runs ComfyUI in CPU mode and a custom node, `gpu_relay`, that intercepts every
prompt. It validates the graph locally, so node errors show in the GUI, registers the job in its
own queue, and streams the worker's websocket messages to your browser. The worker boots ComfyUI
with the GPU, renders, writes to the shared io volume, and stays alive for five minutes after its
last job. A GPU badge in the GUI shows its state, an idle countdown, a cost estimate and the
credits left this month, and lets
you wake it, keep it warm for a chosen time, or stop it now.

## Setup

You need Python 3.12 or newer, [uv](https://docs.astral.sh/uv/), Node 22 or newer, and a Modal
account. The console's Deploy entry builds the phone app for you; a bare `modal deploy` refuses
to run until `studio/dist` exists.

```bash
uv sync                       # local tools only; the app runs on Modal
uv tool install modal && modal setup
python3 -c "import secrets; print(secrets.token_urlsafe(24))" > .access_key
npm --prefix studio ci && npm --prefix studio run build   # the phone app; needs Node 22 or newer
modal deploy modal_app.py     # the first run downloads about 210 GB of models to a volume
tools/sync.sh workflows       # upload the workflows in workflows/
```

The `.access_key` step is not optional: without the file, or with a key shorter than 16
characters, the deploy stops. A container that somehow starts without a key answers every
request with a 503 rather than serving without a login.

Open the URL the deploy prints. A login page asks for the key: paste the contents of
`.access_key`. A cookie keeps you signed in for 30 days; it holds a token derived from the key,
not the key itself. Tools and scripts send the key as the password in a Basic Authorization
header. A POST or a websocket from any other origin is refused, even with the key, because every
`*.modal.run` app counts as the same site as yours.

Run `uv run tools/check.py --stop-stale` after a deploy. It stops leftover containers from the
previous version and runs the acceptance test: authentication, the websocket, model listing, a
small render, queue and history state, cancel and interrupt, two browsers at once, and a LoRA
upload rendered on the warm worker. About a minute, a few cents.

## Daily use

### The console

```bash
uv run tools/console.py
```

This is the front door. An arrow-key menu over everything in this section, so you do not have
to remember any of the commands below. Every action prints the command it runs before running
it, so it doubles as a way to learn them.

| Menu | What it does |
| --- | --- |
| Status | the UI URL, which containers are running, which models you uploaded |
| Open GUI | opens the browser, with or without the key in the URL |
| Wake worker | one small render, so the GPU is warm before you start |
| Sync | pull renders, push a file, push `workflows/`, or clear the volume |
| Files | browse the volumes; copy, move, delete, or send a file to another deployment |
| Models | list, add from disk, Civitai or Hugging Face, remove |
| Tokens | store `CIVITAI_TOKEN` and `HF_TOKEN` so every later session has them |
| Deploy | deploy, then offer to run the acceptance check |
| Check | the acceptance check on its own |
| Stop | stop the running containers, or take the whole app offline |
| Logs | stream the app log for N seconds |

`uv run tools/console.py --status` and `--logs 30` work without a terminal, for scripts.

### In the GUI

- Press `w` for the workflows. `01` renders with Z-Image-Turbo in about ten seconds once the
  worker is warm, `02` with FLUX.2 klein, `04` with Krea 2 Turbo (12B, 8 steps, the best-looking
  of the three and the slowest), `03` upscales an image with SeedVR2 to the size set in
  megapixels; upload the image with the node's button before queueing it.
- `05` is Krea 2 RAW, the same model undistilled: 52 steps at CFG 3.5 instead of 8 at CFG 1, so a
  minute or two per image rather than seconds. It takes a real negative prompt, which Turbo cannot,
  and it is the checkpoint to train a LoRA on. For everyday renders, use `04`.
- `06` takes an image in and carries its look onto a new prompt. It needs one LoRA that is not in
  the catalog: `tools/sync.sh hf Comfy-Org/Krea-2 loras/krea2_style_reference.safetensors loras`,
  no rebuild. Note that this is style, not editing: the open Krea 2 weights are text to image
  only, so asking it to change something in the picture will not work. FLUX.2 klein is the
  editing model here.
- `07` edits part of an image. Name the thing in words ("her jacket") and SAM 3.1 makes the mask;
  the MaskEditor on the Load Image node adds to it if SAM misses something. Only the box around
  the mask is resized, to 1024, so the rest of the photo keeps whatever resolution you uploaded.
  Krea 2 has no inpainting checkpoint, so it cannot see the pixels around the hole the way a real
  one would; `denoise` is the dial between keeping the original and letting it invent, and `09`
  is the version that solves that properly rather than working around it.
- `08` replaces what someone is wearing on Z-Image, with the body pinned: SAM makes the mask,
  SAM 3D Body renders the body as depth, and Z-Image's Fun Controlnet inpaints the crop while
  holding that depth. Because the controlnet sees the pixels around the mask, it runs at full
  denoise. The LoRA slot is off (strength 0); point it at your own LoRA if you have one.
- `09` replaces what someone is wearing. SAM makes the mask, the masked area is cropped out and
  edited at 1024 and stitched back, and LanPaint runs a few extra passes inside each step so the
  new clothing and the body around it agree. `LanPaint_NumSteps` is the first dial to touch: more
  passes, better continuity, one full extra pass of cost each.
- `10` is `09` with the body held in place: SAM 3D Body draws a skeleton and a pose LoRA makes
  Krea 2 follow it. Worth it when the clothing keeps changing the pose underneath. Two unproven
  parts, so `09` stays as the one that works: the LoRA was trained on Turbo and `10` runs it on
  RAW, and nobody has put a pose LoRA and LanPaint together before.
- `11` turns an image into a five-second clip with sound, on MiniMax H3, in the image's shape. Write
  what happens after the prompt's first line, which ties the image to the first frame, and keep its
  three fields: picture, sounds, music. It runs 8 steps with a turbo LoRA; bypass that and set 20 for
  better motion. Read the License section first: H3's license excludes several regions.
- The GPU badge sits in the sidebar (the chip icon) and as a small pill you can drag anywhere or
  close. Cold means nothing is billed. Poke boots the worker before you need it; measured on an
  L40S, that took about 100 seconds cold and 30 seconds when Modal still had the image cached.
  Keep awake pings it inside the idle window for the chosen time. Sleep shuts it down now. Credits
  left this month come from Modal's billing API, which reports what was used, so the badge
  subtracts that from `MONTHLY_CREDITS` in `comfy_modal/config.py` ($30 on Starter, $100 on Team).

### The studio (on your phone)

A second front end at `https://<workspace>--comfypoke-studio.modal.run` (the console's Status
prints it), built for designing characters with Krea 2 from a phone or a desktop. It talks to the
GPU worker directly, so the ComfyUI GUI container stays asleep. Unlock it once with the same
`.access_key`; the cookie lasts 90 days and opens the studio only, not the GUI.

- Everything happens in a workspace, and opening the app shows only the list of them. Each
  workspace keeps its own renders, characters, draft and jobs in flight; nothing of one shows
  in another. All of it is encrypted on the device with the workspace's own key. Give a workspace
  a password (when creating it, or later in the workspace dialog, behind its name in the Library) and that
  key is itself encrypted with the password, so without it the workspace is unreadable, to
  anyone, you included: there is no reset. Without a password the key sits next to the data and
  anyone using the browser can open it. Adding a password to an existing workspace protects it
  from then on, but the browser may keep the old unprotected key on disk until it compacts its
  storage; for work that must never have been readable, create the workspace with a password.
  Section presets and LoRA trigger words are shared by all workspaces. A library from before
  workspaces moves into one called Default the first time the new version opens.
- The prompt is the people in the picture (one to five tabs) and its scene. A person has the rows
  Who, Look, Wearing and Doing, plus Side and Depth once there are two or more or somebody in
  Others; the scene has Others (anybody else there, in a few words, with no tab of their own; a face
  photo or face pass then needs a side), Where, Shot, Style and Extra (verbatim). A row holds phrases, one idea each, and tapping a phrase
  or "+ add" opens that row's sheet: every phrase as a card (switch it off, edit it, remove it,
  drag it by its handle: the prompt says them in that order), and a picker pinned at the bottom
  with the presets in subcategories (women, real-life scenes, underwear and lingerie campaigns)
  and a field to type your own, which can be kept as a preset in the subcategory that is open.
  Any preset, built in or yours, can be removed from its subcategory. The prompt sent is shown underneath, in sentences, since Krea 2's text encoder
  reads sentences better than tags; names never go into it.
- The Scene box takes an idea in your own words. Sort it out has a small model on the GPU put it into the rows (about two
  seconds on a warm GPU); left in the box it is sent as it is. It only uses your words, and says which found no place.
- Enhance, on a finished clip: 1080p, 48 frames a second, or both, as a clip beside it. RTX Video Super Resolution and RIFE;
  about 15 s of GPU for 5 s. It adds crispness, not realism: that comes from the steps, the prompt and the LoRAs.
- Continue, on a finished clip: a part made to go after it or before it, joined to it as a longer clip beside it, up to 30 s. Say
  what happens in it. It can also end on (or start from) a picture, or another clip of the same size, so that clips and pictures
  chain into one. H3 draws the part from the second where it meets the clip, so movement and sound carry over, and a 5 s part
  adds about 4. That second is all it sees: with a checkpoint that takes references, a picture of who is in it (the clip's first
  frame, unless you pick another) keeps the face when somebody turns away and back.
- A clip can cut to a second and third shot (what happens, how close, how long), or, starting from an image, end on another
  one. Not both: H3 draws one path from the first frame to the last. "End a clip on this" in an image's ⋯ picks the end,
  before or after the start; "turn round" swaps the two.
- Camera, in the scene: one tap each for how it is taken (selfie, snapshot, unnoticed), distance, angle, place in the
  frame and sharpness, or a look (phone, old phone, film, studio) that sets several of them with the style and, where
  it is part of the look, the light. "+ compare" beside a group takes several of it, a render each. A clip has Camera
  move too, with how far and how fast.
- A person's face photo is cut out of any picture: the one on the stage, the library's, or one from the device. Only what
  is in the square is kept, and sent with a render. "Find the face", offered while the GPU is awake, sends the whole
  picture once, encrypted, to look for faces. Crop cuts a photo again later. The photo gets into a picture in one of two ways:
  "Drawn in" draws the person from it, in the light of the scene, and "Swapped on" puts the head on afterwards. Clothes in the
  photo come along when it is drawn in: crop to the face to leave them out. With several people it is always swapped on, and
  in a picture that is set in another always drawn in, one person at a time.
- "Set in a picture", on the Scene tab or from an image's ⋯, keeps that picture's place and whoever is in it, and draws somebody
  new into it. Several people come in one after another: set the next picture in the last one. Both use Krea 2 Identity Edit V2,
  which is free for non-commercial use only and may not be used for sexual pictures of real people without their consent.
- Versions: "+ versions to compare" on a phrase adds alternatives (other bras for a bra). Every
  combination of versions is a separate render, once per seed, with the same seeds for every
  version by default, so the images differ only by what varies. The bar under the prompt says
  what it will send ("6 renders: 3 wearing × 2 shot"); tapping it lists each render, sets the
  seeds, and can stop the GPU once the queue is done (the studio waits 20 s after the last job,
  for an automatic upscale, then stops a warm worker). Reuse on one of them brings back exactly
  the version it used.
- A tab is either linked to a saved character (or scene) or new, and says so: "new", "edited", or
  nothing when it matches. Its ⋯ menu saves it, updates or discards changes, saves it as a new
  one, or uses another saved one in its place, with Undo. Saved characters keep their rows with
  versions; side, depth and LoRAs stay with the picture. Characters saved before people and
  versions open with their old text split into phrases; their LoRAs are no longer applied by
  them. The library filters by the saved people in a render. A workspace's saved characters and
  scenes, with your presets and LoRA trigger words, export to one JSON file, which is the backup
  and the way to move them to another device; the file is not encrypted.
- Mark the keepers with the star (or B) and the library's ★ filter shows only those. Download
  zips whatever the library shows, all of it or the starred ones, for one character or all, as
  the PNGs plus `metadata.json` with each one's prompt and settings. The zip is not encrypted.
  In Chrome or Edge (not Safari, iOS or Firefox, which lack the File System Access API) a
  workspace can have a folder instead: Choose folder in the library, and Save, S and "Save N
  shown" write the PNGs straight into it, skip the ones already there, and keep
  `studio-metadata.json` in it up to date. After a browser restart it asks once more for access.
- Purge, in the workspace dialog, deletes every generated image on the device, in every
  workspace (protected ones included, since deleting needs no password), and stops renders in
  flight. Its "also delete the inputs" toggle wipes everything else as well: workspaces,
  characters, drafts, presets, LoRA trigger words and saved folders, so the app starts over as on
  a new device. Both ask for "purge" typed out. Files saved to a folder or downloaded stay; the
  browser frees the space, which is not a secure erase.
- H, or "Hide all images and clips" in the activity sheet, blanks every image on screen to a plain tile
  until pressed again; it stays on across reloads. Prompts and settings stay visible.
- The button at the right of the tab row (and in the full-screen viewer) is always in view: the
  GPU's state, or the running render's progress with how many more are queued and how many
  failed. It opens the activity sheet: every job with its preview, Cancel or Dismiss, the GPU's
  cost and Wake, Extend and Stop, and the workspace (switch it, hide images). While something
  runs, Stop becomes Force stop, which needs its checkbox first: the running renders are lost and
  the worker exits at once, mid-render, instead of after the job.
- Model: any diffusion model file on the models volume, the catalog's and your own uploads in
  `extra/diffusion_models`. Krea 2 Turbo (8 steps, seconds), Krea 2 RAW (52 steps at CFG 3.5, a
  minute or two) and Z-Image-Turbo are verified. Anything else is listed as unverified and runs
  with the family you pick, Krea 2 or Z-Image, which decides the text encoder, VAE and sampler;
  the family is guessed from the file name. A file that does not fit its family fails after the
  GPU has loaded it, and that time is billed. A negative prompt is used whenever CFG is above 1.
  Steps and CFG can be overridden. LoRAs come from `extra/loras` on the models volume,
  which is where `tools/sync.sh lora` puts them; stack up to eight with a strength each (the
  slider covers -6 to 6, typing goes to -8 to 8). A LoRA's
  trigger words are noted once and added to the front of the prompt whenever it is on.
- Size is an aspect ratio times a megapixel count, 0.25 to 2 MP (1 MP is 1024×1024, what the
  models were trained at; above it, expect repeated subjects).
- Zoom with the wheel, a pinch, double-click or double-tap, or Fit, 1:1 and 2:1; drag to pan. The
  zoom and the spot it shows stay when you move to another image, so two seeds compare at the
  same place. On a phone, swipe the image sideways for the next or previous one; zoomed in, the
  ‹ › arrows at the edges do that, since a drag pans. Renders in progress come first, as in the
  library, with their live preview, and turn into the finished image in place. The full-screen
  viewer closes with Back (the iOS edge swipe too) or a swipe down.
- Reframe, in an image's ⋯, makes a new picture out of a part of it: set the frame with one finger or two, in its own
  shape or another. A small cut is sharpened by SeedVR2, which keeps the people who they are. "Past the edges" draws what is
  around the picture (up to twice as wide and high) and puts the picture's own pixels back in the middle. "Different" has the
  image's own model go over the result with what you say; it redraws faces too, more so with more strength. It comes back
  at about a megapixel, a few seconds of GPU each; Upscale makes it bigger. Cutting alone needs no GPU.
- "Start of a clip", in Reframe or from the image a clip starts from, frames where the clip starts and, with a second frame,
  where its camera ends. That one makes no picture: it becomes the camera's move ("pushes in toward her hands"), a direction and
  not an exact frame, so that people move freely. "Land exactly on this picture" makes it into the clip's last frame too; say
  then what has happened by the end, as the same moment twice makes people go back to how they were.
- Upscale runs SeedVR2 7B, workflow 03's one-step restorer, to 2, 4 or 8 MP. With a touch-up
  prompt, the image's own model first redraws it lightly at its size (the words added to its
  prompt, strength 0.05 to 0.8), then SeedVR2 upscales the result. Settings are in the Model
  tab's Upscale section, which can also upscale every new render right away; U, the Upscale
  button, or a library selection start one. The upscale is a new image linked to its source:
  deleting the source deletes its upscales too. The phone sends the image with the request
  (`comfy_nodes/studio_image` decodes it), so nothing touches the io volume.
- Image / Video, beside the run line, switches what Generate makes. A clip (MiniMax H3, 5, 8 or 10 s at about 768p, with
  sound) starts from an image, with Start frame (or A) on any of them, or from words. For somebody from a photo in a place from a
  picture, make that picture in Image mode first and start from it: H3 can take references itself, but tends to open the clip on
  one of them. Clips made that way before stay, and Reuse brings their references back. The prompt is one list: what happens, who is there, the place and look, the camera with its move, and what is heard. From an image the people and the scene are not written, as the picture shows them. A line of speech is who, how
  and the words: `the woman, softly: I missed this.` What H3 reads is shown under the rows word for word, and "write by
  hand" lets you change all of it, for a cut or anything the rows do not say. Clips have their own checkpoint, LoRAs,
  turbo, steps and sampler (Look), length and seeds, at most four at once. Fast takes about a minute for 5 s of a square clip on the L40S, Best about two
  and a half times that. They play muted in a loop, P pauses, and Save gives an MP4. The license of the model is
  MiniMax's own: see [License](#license) before you deploy it.
- Info (or I) in the viewer shows everything recorded about an image: the prompt, model, seed,
  LoRAs, size, file size, source and upscales, and the whole record as JSON. Title, notes, folder
  and character are yours to edit; how the image was made is not. Saved, downloaded and zipped
  PNGs carry the record as text chunks: `parameters` (the plain-text shape other tools read)
  and `studio` (JSON).
- Select, in the library, picks images for ★, Move, Upscale, Save or Zip, and Delete.
- Folders organize the library like a file system: folders inside folders, one image (with its
  upscales and edits) in one place. Work here in a folder, or the Folder line in the Run sheet,
  sends new renders into it; Everything shows every image at once. Deleting a folder moves what
  it held up a level.
- On a computer the library works from the keyboard: arrow keys (or J and K) browse, Z toggles
  1:1, + and - zoom, 0 fits, F or Enter opens full screen, I shows the info, B stars, U upscales,
  M moves to a folder, H hides images, R reuses, S saves, Delete deletes, Escape closes, Cmd or Ctrl+Enter renders,
  and ? lists all of them.
- Batches of up to four: random seeds, or counting up from a fixed seed. Reuse on any render loads
  everything that made it. The bar above Generate estimates the time and cost from this device's
  past renders of the same model.

- Renders are stored on the device only, in the browser's IndexedDB. The graph ends in
  ComfyUI's `SaveImageWebsocket` node, so the image streams back over the worker's socket and no
  file is written to the io volume. The endpoint holds a finished image in memory until the phone
  has saved it, or for 15 minutes if the phone never comes back for it.
- Locking the phone mid-render is fine: the render keeps going, and the app picks it up again
  when it is opened. On iOS, add it to the Home Screen (Share, Add to Home Screen): Safari clears
  a site's storage after seven days without a visit, and a Home Screen app is exempt from that.
- The GPU chip in the corner shows the worker's state and idle countdown; tap it for the session
  cost, the credits left, and Wake, Extend or Stop now.
- Save in the image viewer opens the share sheet on a phone, which is how an image gets into
  the photo library; on a computer it downloads the PNG.
- `npm --prefix studio run dev` runs the app locally with hot reload against a deployed studio:
  set `STUDIO_URL=https://<workspace>--comfypoke-studio.modal.run` first. Without it `/api` is
  not proxied: the app opens and shows what is stored, and says the studio is not answering.
  `npm --prefix studio run dev:mock` runs it against `tools/studio_mock.py` instead: the real
  studio API with a fake worker, so renders and upscales are free flat colors with fake progress.
  The key is `mock`; a prompt with "fail" in it fails.

### From the terminal

- **Tokens.** Civitai downloads need `CIVITAI_TOKEN` (an API key from civitai.com/user/account);
  Hugging Face needs `HF_TOKEN` only for gated repos. The console's Tokens menu writes them to
  `.env`, which is git-ignored and which `tools/sync.sh` reads, so you set them once. A real
  environment variable still wins over the file. `modal deploy` reads `HF_TOKEN` the same way
  and ships it to the image build, so a gated model in `comfy_modal/catalog.py` needs nothing
  else; a Modal secret named `huggingface-secret` also works and takes precedence.
- **From the phone.** In the studio, Look has "Download a model": paste the link of a Civitai or Hugging Face page, pick
  the file, and it goes straight to the volume while you do something else; no GPU runs for it. Trigger words come along.
  Civitai wants your API key for every file: type it once under Tokens there. It is kept encrypted in the workspace, and
  unlike the laptop's it passes through your studio on Modal with each download, which uses it once and stores nothing.
- **LoRAs and other models.** `tools/sync.sh civitai <url>` takes the model page URL, the
  Download button's link, or a bare version id; a model page resolves to its newest version. A
  download link is used exactly as pasted, host and all, because its query string chooses which
  file of the version you get. Interrupted downloads retry and resume. The token is only ever
  sent to `civitai.com`; a link on any other host is refused until you name it in
  `CIVITAI_HOSTS` (in `.env`), because `/api/download/models/` in a URL is not proof of who is
  serving it. The download runs on Modal, but the token stays on this Mac: it only asks Civitai or
  Hugging Face for the file's signed CDN link, and that link is what Modal gets. Only
  `.safetensors` and `.gguf` files are accepted, since a pickle (`.ckpt`, `.pt`, `.pth`) can run
  code when a node pack loads it; put `ALLOW_PICKLE=1` in front of the command for one you trust.
  `tools/sync.sh hf <owner/repo> <file>` and `tools/sync.sh lora <file>` cover Hugging Face and a
  file on disk. Each shows up in the dropdown on the next page load; put a LoraLoaderModelOnly
  node between the model and the sampler to use it. Add a folder as the last argument for other
  kinds of files, for example `upscale_models`.
- **LoRAs and checkpoints for clips.** The same three commands with `--h3`, for a file made for MiniMax H3:
  `tools/sync.sh civitai <url> --h3` for a LoRA, `tools/sync.sh civitai <url> diffusion_models --h3` for a checkpoint
  (the console asks). The studio then lists it in Video mode under Look, and not among the image models. It goes by the
  file's name, which `--h3` completes when it does not say H3. The deploy's own checkpoint is the pruned int8 one,
  21 GB: take that build of another; the 40 and 66 GB ones have not been run here. One with a turbo merged in runs
  without the turbo LoRA, in about 8 steps: with "turbo" in its name the studio sets that itself. A `ref2va` one
  is listed for clips from references, one with "hybrid" in its name for both.
- **Files on the volumes.** `tools/sync.sh ls [io|models|data|<volume name>] [path]` lists, and
  `cp`, `mv` and `rm` act on a volume without a round trip through this Mac. Any volume in the
  workspace works by name, not just this deployment's three. `rm` on a folder lists what is
  inside and refuses without `-r`, because Modal volumes have no undelete. Copies are
  server-side, so moving a render into `input/` to upscale it is instant however big it is:
  `tools/sync.sh cp io output/ComfyUI_00012_.png input/ComfyUI_00012_.png`.
- **Between two deployments.** `uv run tools/transfer.py --list` shows the volumes in the
  workspace, and `uv run tools/transfer.py <src-volume> <path> <dst-volume> [path] [--move]`
  copies between any two of them, so a LoRA can go from one comfypoke setup to another:
  `uv run tools/transfer.py comfypoke-models extra/loras/mine.safetensors other-models`.
  Modal cannot copy across volumes by itself, so this runs a small CPU container with both
  mounted and copies there; the file never travels through this Mac. Both volumes have to be in
  the same Modal workspace. The console does the same thing from Files, under a chosen file.
- **Renders in and out.** `tools/sync.sh pull` copies new renders to your sync folder
  (`SYNC_DIR`, default `~/comfy-renders`), each file once. The console sets it under Sync, set
  the sync folder, and saves it to `.env`; when the folder is missing at pull time (a drive not
  plugged in yet) it waits for you to plug it in or pick another. `tools/sync.sh clear` pulls, then
  empties output, previews and uploads on the volume. `tools/sync.sh push <file or folder>`
  uploads images from this Mac to the input folder.
- **Headless renders.** `uv run tools/render.py turbo "a prompt"` renders without the GUI;
  `tools/render.py api <prompt.json>` submits any API-format prompt, which the GUI exports under
  Workflow, Export (API).

## Adding things

Install nothing through the Manager's GUI and expect it to last. The container is rebuilt from the
image on every cold start, so a node pack or a model downloaded into it is gone the next time the
worker scales to zero, and the workflow that needed it fails with nothing obviously missing. Three
places survive: `catalog.py` and `NODE_PACKS` (baked into the image at deploy), and `extra/` on
the models volume (uploaded, no deploy). Everything else is borrowed.

- **A model**: one line in `comfy_modal/catalog.py` (Hugging Face repo, file, ComfyUI models
  folder), then `modal deploy modal_app.py`. The download layer is cached, so a new file downloads
  once and the rest is untouched. Files you upload by hand go to `extra/<folder>/` on the models
  volume through `tools/sync.sh` and need no deploy.
- **A custom node pack**: its registry id in `NODE_PACKS` (or its repo and commit in `GIT_PACKS`) in the same file, then deploy. Packs are
  installed in a layer after the models, so adding one does not re-download anything.
- **A workflow**: build it in the GUI and save it, which stores it on the data volume, or add a
  function to `tools/build_workflows.py`, which writes the GUI JSON and an API-format prompt for
  headless rendering. `tools/sync.sh workflows` uploads `workflows/` and removes numbered
  workflows you have deleted; workflows saved from the GUI are left alone.
- **A workflow you would rather not publish**: `workflows/private/` is skipped by this repo's
  `.gitignore` and is meant to be its own git checkout, pointed at a private repo of yours. It
  uploads with everything else and shows up under `private/` in the workflow sidebar.

      git clone git@github.com:you/your-workflows.git workflows/private
      tools/sync.sh workflows-save "new outfit swap"   # commit and push it without leaving here

  The numbered workflows are generated, so edit those in `tools/build_workflows.py` instead.
  The exception is `08`, which was built in the GUI: edit it there and save it over the file.
- **Another GPU**: `GPUS` in `comfy_modal/config.py` is tried in order each time a worker boots,
  L40S then A100-40GB, so a shortage of one does not leave a prompt waiting.
  `MODAL_GPU=H100 modal deploy modal_app.py` pins a single type. Every other tunable, idle windows,
  ports, volume names, the GPU prices shown in the badge, sits in the same file.

## Layout

| Path                          | What it is                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| `modal_app.py`                | Deploy entry point; imports the container classes and the studio endpoint            |
| `comfy_modal/config.py`       | Every tunable and the env-var contract with the custom nodes                         |
| `comfy_modal/catalog.py`      | Models and node packs to install                                                     |
| `comfy_modal/image.py`        | The container image: ComfyUI, node packs, model downloads                            |
| `comfy_modal/ui.py`           | The CPU class that serves the GUI                                                    |
| `comfy_modal/worker.py`       | The GPU class: runs prompts, streams progress and logs back, publishes its heartbeat |
| `comfy_modal/comfy.py`        | Starts ComfyUI inside a container                                                    |
| `comfy_modal/studio/`         | The studio's server: the endpoint, its API (jobs streamed as server-sent events, GPU controls) and its graphs |
| `studio/`                     | The phone app: React, Vite, TypeScript; built to `studio/dist` before a deploy       |
| `comfy_nodes/gpu_relay`       | Custom node in the UI container: relays prompts, serves the GPU badge                |
| `comfy_nodes/access_key`      | Custom node: the login gate                                                          |
| `comfy_nodes/extra_models`    | Custom node: makes hand-uploaded models visible without a restart                    |
| `comfy_nodes/modal_proxy_fix` | Custom node: keeps the websocket alive behind Modal's proxy                          |
| `tools/`                      | Console, sync, volume files, cross-deployment transfer, render, check, workflows     |
| `workflows/`                  | The default workflows                                                                |

## Costs

Modal bills per second while a container runs. The GUI runs on a small CPU container that sleeps
after ten idle minutes; the worker is an L40S by default at about $1.95 per hour list price and
sleeps five minutes after its last render. The studio endpoint is a quarter of a CPU that sleeps
after ten idle minutes, a fraction of a cent each time. When Modal has no L40S free it boots an A100 40 GB
instead, at about $2.10 per hour, and that one sleeps after two idle minutes so the next boot
can go back to an L40S. Both URLs are public, so any request to them, signed in or not, wakes
or holds the GUI or studio container (never the GPU): a script that hits them every few minutes
keeps those CPU containers up at your cost. That is cents a day. Estimates from measured times at
list prices, compute only:

| Session | GPU time billed | About |
|---|---|---|
| Twenty renders spread over an hour (Z-Image-Turbo, 10 s each, worker awake between them for a while) | about 15 min | $0.50 plus a few cents of CPU |
| An afternoon of steady iteration, three hours, worker kept awake | 3 h | $6 |
| A month of occasional use, ten one-hour sessions | about 2.5 h | $5 |

A cold boot costs its 100 seconds like any other GPU time, about five cents.

Storage for the models is free in practice: Modal's volume pricing includes 1 TiB per month at
no charge, and the default models are about 210 GB. Modal's Starter plan is also $0 per
month with $30 of compute included, so the occasional-use row above sits inside the free tier.
Check [modal.com/pricing](https://modal.com/pricing) for current rates.

**Set a cap in Modal.** Nothing in comfypoke stops GPU spend: the credits shown in the GUI and the
studio are a reading, not a limit, and a leaked access key could run the GPU around the clock (an
L40S kept awake is about $47 a day). Modal can stop it: on the workspace's Usage & Billing page,
set a **workspace budget** (a monthly cap on usage) and, if you pay beyond the included credits, a
**spend limit** (a monthly cap on what you pay after credits). Only the workspace's owners and
managers can change them. See [Modal's budgets guide](https://modal.com/docs/guide/budgets).

## Why not something else

Worth being straight about, because the answer is not always this.

- **[Comfy Cloud](https://comfy.org/pricing)** is Comfy Org's own hosted ComfyUI and it also
  does not bill you while you edit a graph. It is the better choice if you want zero setup.
  The trade is a fixed set of custom nodes, your own LoRAs on the higher tiers, and a cap on
  how long one workflow may run. comfypoke has no node allowlist and no run ceiling, and costs
  a `modal deploy` to get there.
- **Hourly hosts** like RunComfy and ThinkDiffusion bill the GPU for every minute the machine
  is up, including the time you spend wiring nodes. Their auto-stop timers cap the damage but
  do not stop the meter.
- **Renting a pod** on RunPod or Vast.ai is cheaper per GPU hour than Modal, plainly. It is
  the better deal if you render for hours at a stretch. This is for bursty work, where the
  bill is mostly idle time and here idle time is five minutes and then nothing.
- **Your own GPU** wins if you use it daily. 48 GB of VRAM is the reason not to buy one.

## Workflow packs

The workflows here cover text to image, upscaling and Krea 2 edits inside a mask. Packs with more
involved pipelines, head swaps for consistent characters, clean-up and restore, are sold
separately and drop into the same `workflows/` folder:
they upload with the same `tools/sync.sh workflows` command. Link to follow.

## License

MIT. The models have their own licenses. Z-Image-Turbo, FLUX.2 klein 4B and SeedVR2 are
Apache 2.0. FLUX.2 klein 9B is under Black Forest Labs' own licence and is gated on Hugging
Face: accept it at huggingface.co/black-forest-labs/FLUX.2-klein-9B and have `HF_TOKEN` set
when you deploy, or remove those two lines from `comfy_modal/catalog.py`. Krea 2 Turbo is under
the Krea 2 Community License (huggingface.co/Comfy-Org/Krea-2), which is not an open-source
licence: read it before you use its output commercially. MiniMax H3 is under the MiniMax H3
Community License (huggingface.co/MiniMaxAI/MiniMax-H3), which excludes the EU, the UK, South Korea
and the USA, for running it and for using what it makes: unless MiniMax has granted you more,
remove its five lines from `comfy_modal/catalog.py` there.
