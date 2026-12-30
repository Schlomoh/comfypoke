# Working on this repo

Notes for coding agents and for people who like a map. The README explains the setup; this file
explains where things are and how to change them without breaking the deployment.

## Map

- Two products on one platform. The GUI: ComfyUI on Modal (`comfy_modal/ui.py`, `worker.py`, the relay and badge in
  `comfy_nodes/gpu_relay`, the numbered `workflows/`). The studio: the phone app (`studio/`, see `studio/AGENTS.md`)
  and its server (`comfy_modal/studio/`: `endpoint.py`, the API in `api/`, the graphs in `graphs/`), with its own
  nodes `comfy_nodes/studio_face`, `studio_image`, `studio_text` and `studio_video`.
- The platform both stand on: `comfy_modal/` (`app.py`, `image.py`, `config.py`, `catalog.py` and `pins.py`,
  `volumes.py`, `seal.py`, `fetch.py`, `comfy.py`).
- The laptop's tools: `tools/` (the console and its `console_*.py` helpers, `sync.sh`, `fetch.py`, `files.py`,
  `transfer.py`, `pull.py`; the workflow builder, `render.py` and `object_info_snapshot.py`; `check.py`, the
  acceptance test, and `studio_mock.py`). Tests in `tests/`.

## Shape

- Two Modal classes in one app: `UI` (CPU, `comfy_modal/ui.py`) and `Worker` (GPU,
  `comfy_modal/worker.py`). Both build from the image in `comfy_modal/image.py`. Adding a
  container role means a new module plus one import in `modal_app.py`.
- A third, lighter piece: the studio endpoint (`comfy_modal/studio/`: `endpoint.py`, the API in `api/`), a
  FastAPI function on its own slim image that serves the phone app in `studio/` (React, Vite,
  TypeScript; `studio/dist` must be built before a deploy) and calls `Worker` directly with the
  graphs in `comfy_modal/studio/graphs/`. Jobs live in that one container's memory
  (`max_containers=1`) and stream as server-sent events that end after 100 s and resume with
  Last-Event-ID, because Modal cuts any HTTP response at 150 s. Images reach the phone through
  `SaveImageWebsocket` and are stored in the browser's IndexedDB; nothing is written to a volume.
  Every image crosses Modal sealed (`comfy_modal/seal.py`): the phone derives an AES-GCM transport
  key from the workspace key and the deploy's key id, and sends it with each request wrapped for the worker's RSA-OAEP key,
  which each deploy mints on the laptop (private half in the Worker's Secret only). `Worker.run`
  opens the prompt's images before ComfyUI sees them and seals every image frame before it leaves,
  so the studio holds ciphertext and no key. A new graph that carries an image must carry it in a
  `StudioImageBase64` node (a clip, in `StudioVideoBase64`), the only ones the worker opens, and output only through
  `SaveImageWebsocket` or, for a clip, `StudioVideoOutput`, or for a text `StudioTextOutput`: the worker refuses a keyed graph with any other output node, and passes back
  only the message types the studio reads. The GUI's prompts carry no key and are not encrypted.
- Custom nodes in `comfy_nodes/` run inside ComfyUI in the containers. They cannot import
  `comfy_modal`, so everything they need arrives through environment variables. The contract is
  `CONTAINER_ENV` in `comfy_modal/config.py`: the nodes read exactly those names and fail at
  start when one is missing.
- The relay (`comfy_nodes/gpu_relay/__init__.py`) is an aiohttp middleware on the UI's server. It
  intercepts POST `/prompt`, `/interrupt`, `/queue` and the job cancel routes, and registers
  `/gpu/*` routes for the badge. `js/gpu_status.js` is the frontend half.
- The worker's `run` is an async generator; the relay consumes it with `remote_gen`. Messages are
  `(kind, payload)` tuples: `json` (a ComfyUI websocket message), `bytes` (a preview), `log` (lines
  from the worker's ComfyUI log), `history` (the final history entry).
- Volumes: `comfypoke-models` at `/cache` (Hugging Face cache plus `extra/<folder>/` for uploads),
  `comfypoke-io` at `/io` (`input`, `output`, `temp`), `comfypoke-data` at `/data` (ComfyUI's user
  directory, UI only). The io volume is reloaded before each `executed` message and on each
  `/object_info` request so the GUI can serve new files. Hand-uploaded files on the models volume
  are symlinked into `models/<folder>/` from the mount before every request that lists or
  validates models (`/object_info`, the model sidebar, POST `/prompt`): a tab left open across a
  container restart never asks for `/object_info` again. A file uploaded after the
  container started needs a reload of the models volume first, and on a worker with a model loaded
  that reload fails, so only that file is copied in through the volume API. Never copy the whole
  `extra/` tree: it is over a hundred gigabytes. The data volume is reloaded on `/userdata` requests, which is how workflows
  uploaded with `tools/sync.sh workflows` appear in the running GUI.

## Changing things

- Models and node packs: `comfy_modal/catalog.py`, then deploy. Everything the image installs is pinned
  (`tests/test_pins.py` checks): a pack by registry version in `NODE_PACKS` or by commit in `GIT_PACKS`, a model repo by commit in `REVISIONS`
  (never rename a repo there, its cache folder would download again), Python packages in
  `comfy_modal/requirements-image.txt`, which Dependabot watches. A bump is deliberate: read the pack's changes first.
  The image installs ComfyUI without ComfyUI-Manager. Files from Civitai or Hugging Face go straight
  into the models volume from Modal's side: `tools/sync.sh civitai|hf` (and the console) call `tools/fetch.py`,
  which runs `comfy_modal/fetch.py`. From the laptop the token never reaches Modal: `comfy_modal/links.py` sends it only to its own host
  (`config.TOKEN_HOSTS`, https) and the signed link that host redirects to is passed on. The studio downloads too (`studio/api/downloads.py`,
  `sources.py` for what a link leads to, `fetch.download`, progress in the Modal Dict `config.DOWNLOADS`): there the phone sends
  its token with the request, and the studio uses it in memory for that one link. Never store, log or pass it on. Only `.safetensors` and
  `.gguf` are fetched or uploaded unless `--allow-pickle` (`ALLOW_PICKLE=1` for sync.sh). `--local` is the old way, through
  the laptop. Keep the model layer before the
  node-pack layer in `image.py`, so a pack change never re-downloads models.
- Tunables: `comfy_modal/config.py` only. Never hard-code a volume name, port or app name in a
  node or a tool; tools read them through `from comfy_modal import config`.
- Workflows: `tools/build_workflows.py` writes both the GUI JSON and the API prompt, for every
  numbered workflow except `08`, which was built in the GUI and has no API prompt. New node
  types need an entry in `SPEC` and `WIDGET_NAMES` in `tools/workflow_graph.py`: the input names
  in ComfyUI's order and the widget names in the order the node declares them. Read them from the
  running server with `GET /api/object_info/<NodeType>`. A wrong order does not error: the GUI shows
  the values under the wrong widgets and the API prompt sends them to the wrong inputs.
- Studio: its graphs are `comfy_modal/studio/graphs/` (`models.py` the families and files, `parts.py` what every graph is
  built from, `renders.py`, `reframe.py`, `people.py` and `video.py` the graphs), built with `comfy_modal/studio/graph.py`: `G.add` hands out node ids,
  so no id means anything. A node the studio watches carries a `stage` (what the phone shows while it runs) or a
  `role` (`sampler`, `dresser`, `swapper`, `upscaler`, `output`, `clip`) in its `_meta`; the API and the mock read those
  back. A model family (encoder, VAE, sampling) is one entry in `FAMILIES`; a file tested with the studio goes in
  `VERIFIED` with its settings; a file for clips is one whose name says H3 (`config.is_h3`), and `graphs.Run` is how a clip
  is sampled; what H3 reads is written by the app (`studio/src/domain/recipe/script.ts`). From references H3 is another checkpoint with a node and turbo LoRA of its own (`graphs.REF`);
  `config.h3_modes` tells by its name which checkpoint does what; a model file format is one entry in `LOADERS` plus its node pack.
- Tests: `uv run pytest -q tests` builds every graph (`tests/samples.py`) and checks it against ComfyUI's node
  definitions in `tests/object_info.json`; after adding a node type or pack, deploy and refresh that file with
  `uv run tools/object_info_snapshot.py`. `npm --prefix studio test` runs vitest on the pure domain code. `uv run ruff check .` lints the Python (the rules are
  in `pyproject.toml`). CI runs all three.
- The studio app (`studio/`): its own `studio/AGENTS.md` has the rules (layers, sealing, `db.version`) and where
  each part of the app lives. Read it before changing anything there.
- Console: `tools/console.py` is a questionary menu; each entry is a function in the `ACTIONS` table that
  shells out to the other tools and prints the command it runs. Add an entry there, not a new script. Its helpers
  are beside it: `console_term.py` (run, ask), `console_settings.py` (.env, tokens, the sync folder) and
  `console_volumes.py` (models and the file browser).
- Frontend: the badge is plain JS on ComfyUI's extension API (`app.registerExtension`,
  `app.extensionManager.registerSidebarTab`). No build step. The studio app is the exception:
  `npm --prefix studio run build`, which the console's Deploy runs, and CI runs its `check` too.

## Verifying

- `uv run tools/check.py --stop-stale` against the deployed URL is the acceptance test. Run it
  after every deploy and treat a failure as a bug in the change, not in the check, until proven
  otherwise. It renders a small image, so it costs a few cents and needs a warm or cold worker
  either way.
- `uv run tools/render.py api tools/<name>_api.json` renders a workflow headlessly; the builder
  writes those files. Look at the output image before judging a change to a workflow.
- `modal app logs comfypoke` streams both containers' logs; the GUI's logs panel shows the worker's
  lines prefixed with `[gpu]`.

## Conventions

- Small modules, one concern each, comments only where the reason is not obvious from the code.
  `tests/test_layout.py` holds two of it: a Python module stays under 400 lines, and `studio/src/domain` keeps its
  modules in subject folders.
- The deploy id gate: every deploy mints `DEPLOY_ID` on the laptop and ships it to both classes;
  a worker from an older deploy refuses new prompts and the relay retries once on a fresh container.
  Keep that in mind when adding worker methods: `ping` and `stop` are exempt on purpose.
- Never commit `.access_key`. Tokens for Civitai and Hugging Face are environment variables on
  the laptop, or sealed on the phone (`studio/src/data/db/tokens.ts`), never in the repo, the image, a Modal Secret or a backup.
