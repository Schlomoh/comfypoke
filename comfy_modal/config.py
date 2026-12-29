"""Every tunable in one place. Pin one GPU type with MODAL_GPU=H100 at deploy time."""
import os
import re
import time

import modal

APP_NAME = "comfypoke"  # deployed URL: https://<workspace>--comfypoke-ui-ui.modal.run

# Tried in order each time a worker starts. When Modal has no L40S free, a prompt used to wait in
# its queue until one turned up; now the next type boots instead. A running worker keeps the GPU it
# got, so a fallback one idles out sooner (FALLBACK_IDLE_SECONDS) and the next boot tries L40S again.
GPUS = [os.environ["MODAL_GPU"]] if os.getenv("MODAL_GPU") else ["L40S", "A100-40GB"]  # 48 GB, 40 GB

# List prices per hour from modal.com/pricing, for the badge's cost estimate (edit if they change).
GPU_RATES_PER_HOUR = {"L40S": 1.95, "A100-40GB": 2.10, "A100-80GB": 2.50, "H100": 3.95, "H200": 4.54, "B200": 6.25}

# The plan's monthly credit allowance (Starter $30, Team $100). Modal's billing API reports the
# credits used this month but not what is left, so the badge subtracts from this.
MONTHLY_CREDITS = 30

# Inside the containers
COMFY_DIR = "/root/comfy/ComfyUI"
CACHE_DIR = "/cache"  # models volume: HF download cache + extra/<subdir>/ for hand-uploaded files
DATA_DIR = "/data"  # UI only: user/ (saved workflows, settings, its sqlite db)
IO_DIR = "/io"  # shared: output/ and input/

WORKER_PORT = 8188
UI_PORT = 8000

# Seconds of idleness before a container shuts down. The worker keeps its
# models loaded while alive, so a longer window means faster iteration at the
# price of idle GPU time (about 16 cents per 5 minutes on an L40S). The GUI's
# GPU badge has a keep-warm control for longer sessions.
WORKER_IDLE_SECONDS = 300
UI_IDLE_SECONDS = 600
FALLBACK_IDLE_SECONDS = 120  # a worker on anything but GPUS[0]; keep-warm still holds it

# A render sends progress every step, but a one-step model (SeedVR2 7B, 16 GB)
# sends nothing between "executing" and its result: loading it from the volume
# cold plus a 4 MP pass took over 300 s. This long without any message means
# the worker is wedged: the relay interrupts the prompt and reports an error.
WORKER_TIMEOUT_SECONDS = 900
# A prompt waiting in ComfyUI's queue hears nothing either, for as long as the one ahead runs, and a long video can
# take more than those 900 s. The worker says "queued" this often while it waits, so a prompt in
# ComfyUI's queue times out only behind a wedged one. One still waiting for a Worker slot (max_inputs) says nothing.
QUEUE_BEAT_SECONDS = 60

# Modal's own ceiling on one Worker call, which is a different thing from the watchdog above: the
# watchdog fires on silence, and a render that streams progress every step is never silent, so
# this is what actually ends a long job. It defaults to 300 s, which a 52-step render at any real
# resolution walks straight past, and the failure reads as FunctionTimeoutError rather than as
# anything to do with the picture. An hour is past the point where you would want it to stop.
WORKER_CALL_TIMEOUT = 3600

# The phone app's endpoint (comfy_modal/studio/endpoint.py). A render keeps running after the phone drops
# its connection, and the image waits in that container's memory until the phone fetches it. A
# running render is not a Modal input, and a phone locked mid-render sends nothing: while any job runs the
# container asks itself for a page this often (studio/api/awake.py), or a few queued videos would outlast the window
# below and be lost with it. After the last job the window holds it for STUDIO_JOB_TTL and a bit.
STUDIO_AWAKE_SECONDS = 300
# Idle, a quarter CPU for 20 minutes is about a cent.
# The GUI's "Keep awake" holds the GPU warm and billed; the relay refuses anything longer. Its longest option is 2 h.
KEEP_WARM_MAX_MINUTES = 120

STUDIO_IDLE_SECONDS = 1200
STUDIO_JOB_TTL = 900  # seconds a finished image waits in memory for a phone that lost the stream
# "Stop the GPU when the queue is done" waits this long after the last job: an automatic upscale is
# sent by the phone a moment after its render is stored, and should not boot a fresh worker.
STUDIO_STOP_GRACE_SECONDS = 20
# The studio runs in one container of 2 GB (studio/endpoint.py), and an OOM there loses every job and cached image at once.
# Its memory is the image cache, the jobs' events (a 4 MP PNG is 10 to 20 MB of base64) and what a request holds.
STUDIO_IMAGE_CACHE_MB = 400  # sealed images sent once and referred to by hash (studio/api/images.py)
STUDIO_JOB_MEMORY_MB = 600  # jobs' images and previews; past it the oldest a phone has collected go, then new jobs wait
STUDIO_MAX_JOBS = 128  # running and queued at once, more get a 429; one batch from the phone can be 36
STUDIO_MAX_BODY_MB = 64  # any request to /api/*; an image upload has its own, lower cap

VOLUME_MODELS = f"{APP_NAME}-models"
VOLUME_DATA = f"{APP_NAME}-data"
VOLUME_IO = f"{APP_NAME}-io"

HF_SECRET_NAME = "huggingface-secret"  # optional, only for gated repos
# The hosts each download token may be sent to (tools/fetch.py, tools/sync.sh), their subdomains included; CIVITAI_HOSTS
# in the environment or .env adds Civitai mirrors you trust.
TOKEN_HOSTS = {"CIVITAI_TOKEN": ("civitai.com",), "HF_TOKEN": ("huggingface.co",)}
# Model files a download or upload may be: weights that load without running code. A pickle (.ckpt, .pt, .pth, .bin) can
# run code when a node pack loads it with torch.load; --allow-pickle (ALLOW_PICKLE=1 for tools/sync.sh) lets one through.
SAFE_MODEL_TYPES = (".safetensors", ".gguf")
DOWNLOADS = f"{APP_NAME}-downloads"  # Modal Dict: how far each of the studio's model downloads is (fetch.py, studio/api/downloads.py)
STUDIO_MAX_DOWNLOADS = 2  # at once


def download_progress(ticket: str) -> str:
    """The key of config.DOWNLOADS that a download itself writes to; its ticket's is the studio's."""
    return f"{ticket}/progress"


ACCESS_KEY_FILE = ".access_key"  # repo root, git-ignored, read at deploy time only
ACCESS_KEY_MIN_LENGTH = 16  # a deploy with a shorter key stops: an empty or truncated file would publish both apps

# Minted once per `modal deploy` on the laptop and shipped to both classes, so a
# worker container left over from the previous deploy rejects the new UI's
# prompts instead of rendering them with old code. Inside a container it is the
# value the Secret carried in.
DEPLOY_ID = time.strftime("%Y%m%d-%H%M%S") if modal.is_local() else os.environ.get("COMFY_DEPLOY_ID", "")

# Env-var contract with comfy_nodes/, which run inside ComfyUI and cannot import
# this package. Both classes ship container_env() as a Modal Secret; the nodes
# read exactly these names and fail at start when one is missing. The UI adds
# COMFY_RELAY=1 and COMFY_ACCESS_KEY, which turn on the relay and the key gate, and
# COMFY_DATA_VOLUME, which extra_models reloads on /userdata requests.
# Two more role variables carry the studio's image keypair (seal.py): the private half for the
# Worker alone, the public half for the studio. Neither belongs in CONTAINER_ENV, which every class gets.
TRANSPORT_PRIVATE_ENV = "COMFY_TRANSPORT_PRIVATE"  # PKCS#8 DER, base64
TRANSPORT_PUBLIC_ENV = "COMFY_TRANSPORT_PUBLIC"  # SubjectPublicKeyInfo DER, base64, which WebCrypto imports as "spki"
CONTAINER_ENV = {
    "COMFY_MODAL_APP": APP_NAME,  # gpu_relay: app that hosts Worker
    "COMFY_IO_VOLUME": VOLUME_IO,  # gpu_relay: committed before each prompt so uploads reach the worker
    "COMFY_DEPLOY_ID": DEPLOY_ID,  # gpu_relay: sent with each prompt; Worker.run rejects any other value
    "COMFY_WORKER_TIMEOUT": str(WORKER_TIMEOUT_SECONDS),  # gpu_relay: seconds without a worker message before the job is failed
    "COMFY_MODELS_VOLUME": VOLUME_MODELS,  # extra_models: volume holding hand-uploaded files
    "COMFY_EXTRA_MODELS": "extra",  # extra_models: their path on it, linked into models/<folder>/ before every request that lists models
    "COMFY_MODELS_MOUNT": CACHE_DIR,  # extra_models: where the models volume is mounted, so the links can point into it
    "COMFY_GPU": GPUS[0],  # gpu_relay: shown in the GUI's GPU badge while no worker is up; a running one reports its own
    "COMFY_STATE_DICT": f"{APP_NAME}-worker-state",  # gpu_relay + Worker: Modal Dict with the worker's heartbeat (state, since, last job)
    "COMFY_WORKER_IDLE": str(WORKER_IDLE_SECONDS),  # gpu_relay: idle window shown as a countdown in the GUI
    "COMFY_GPU_RATE": str(GPU_RATES_PER_HOUR.get(GPUS[0], 0)),  # gpu_relay: cost estimate in the GUI, same caveat
    "COMFY_MONTHLY_CREDITS": str(MONTHLY_CREDITS),  # gpu_relay: credits left this month, in the GUI
    "COMFY_KEEP_WARM_MAX_MINUTES": str(KEEP_WARM_MAX_MINUTES),  # gpu_relay: the longest keep-warm it accepts
}


def container_env(**role: str) -> dict:
    return {**CONTAINER_ENV, **role}

# A file on the models volume is known only by its name (listing reads no file). One that says H3 is for clips: the studio
# offers it in Video mode and not for images. tools/sync.sh --h3 puts it in the name of one that does not say so.
_H3 = re.compile(r"mini[\s_-]*max[\s_-]*h3|(?<![a-z0-9])(mm)?h3(?![a-z0-9])", re.I)


def is_h3(file: str) -> bool:
    return bool(_H3.search(file))


def h3_modes(file: str) -> dict[str, bool]:
    """What an H3 checkpoint starts a clip from, by the names its makers give: "ref2va" (or "ref2v") one from references,
    "hybrid" one that does both, and any other from words or a first frame."""
    hybrid, references = "hybrid" in file.lower(), "ref2v" in file.lower()
    return {"frames": hybrid or not references, "references": hybrid or references}


def h3_name(file: str) -> str:
    return file if is_h3(file) else f"minimax_h3_{file}"
