"""Container image: ComfyUI via comfy-cli, node packs, model symlinks, our custom nodes.
Build pattern after caru-ini/modal-comfyui."""
import os
from pathlib import Path

import modal

from . import config, volumes
from .pins import pinned
from .catalog import GIT_PACKS, MODELS, NODE_PACKS, REVISIONS

COMFY_VERSION = "0.37.0"


def download_models(models: list, comfy_dir: str, cache_dir: str):
    """Runs inside the image build. Self-contained on purpose: Modal ships this
    function's source plus these arguments, nothing else from the package."""
    import os
    from pathlib import Path

    from huggingface_hub import hf_hub_download
    from huggingface_hub.errors import GatedRepoError, RepositoryNotFoundError

    skipped = []
    for repo, file, folder, name, revision in models:
        try:
            src = hf_hub_download(repo, file, revision=revision, cache_dir=cache_dir, token=os.environ.get("HF_TOKEN"))
        except (GatedRepoError, RepositoryNotFoundError):
            # One model you have not been granted must not cost everyone else their deploy: the
            # others still install and this one is simply missing from the dropdowns. Accept the
            # licence on the repo page, put HF_TOKEN in your environment or .env, deploy again.
            # RepositoryNotFoundError too: a gated repo asked for without a token answers 401 and
            # Hugging Face reports it as "not found" rather than admit the repo exists.
            print(f"SKIPPED (no access with this HF_TOKEN, gated or private): {repo}/{file}")
            skipped.append(f"{repo}/{file}")
            continue
        dst = Path(comfy_dir, "models", folder, name or Path(file).name)
        dst.parent.mkdir(parents=True, exist_ok=True)
        if dst.is_symlink() or dst.exists():
            dst.unlink()
        dst.symlink_to(src)
        print(f"{repo}/{file} -> {dst}")

    if skipped:
        print("\nnot installed, no access: " + ", ".join(skipped))


def local_hf_token() -> str:
    """HF_TOKEN as the rest of the tools see it: the environment first, then .env, which is
    where the console's Tokens menu puts it. Only read on this Mac, at deploy time."""
    if not modal.is_local():
        return ""
    if os.environ.get("HF_TOKEN"):
        return os.environ["HF_TOKEN"].strip()
    env_file = Path(__file__).resolve().parents[1] / ".env"
    if env_file.exists():
        for line in env_file.read_text().splitlines():
            key, _, value = line.partition("=")
            if key.strip() == "HF_TOKEN":
                return value.strip()
    return ""


def hf_secrets() -> list:
    """Only gated repos need a token, and the models in catalog.py download inside the image
    build, in a container that cannot see this Mac's environment. So whatever token you already
    have has to be shipped to that container.

    HF_TOKEN in your shell or in .env is enough, the same one `tools/sync.sh hf` uses; it is
    read here at deploy time and sent as a Secret, the way .access_key already is. A Modal
    secret named huggingface-secret still works and wins, for a token you would rather not keep
    in a shell."""
    try:
        s = modal.Secret.from_name(config.HF_SECRET_NAME)
        s.hydrate()
        return [s]
    except modal.exception.NotFoundError:
        pass
    token = local_hf_token()
    return [modal.Secret.from_dict({"HF_TOKEN": token})] if token else []


NGX_DRIVER = "580.95.05"
NGX_SHA256 = "849ef0ef8e842b9806b2cde9f11c1303d54f1a9a769467e4e5d961b2fe1182a7"
NVIDIA_VFX = ("https://pypi.nvidia.com/nvidia-vfx/nvidia_vfx-0.2.1.0-cp312-abi3-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl"
              "#sha256=ade6f9191d43cf9d94d9e950cc11e38c3a790788f85b4565df8ceb578baf37e8")

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("git", "libgl1", "libglib2.0-0")
    # Every version is in requirements-image.txt, which Dependabot watches. hf_transfer is gone from huggingface_hub 1.x;
    # hf-xet is what HF_XET_HIGH_PERFORMANCE below speeds up.
    .uv_pip_install(*pinned("comfy-cli", "huggingface_hub"))
    # Pinned on purpose. Without a version comfy-cli installs the latest master commit, and this
    # layer is then cached forever: adding a model to catalog.py rebuilds the layer below it, so a
    # model needing newer ComfyUI code fails against a months-old checkout. Bump this number to
    # update ComfyUI, which is also what makes the rebuild happen. Krea 2 needs 0.26 or newer.
    # --skip-manager: ComfyUI-Manager installs any git URL or pip package from the GUI, which is code execution in the
    # container for anyone with the key; and what it installs is gone at the next cold start. Packs come from catalog.py.
    # --cuda-version: the build has no GPU to ask, and comfy-cli then installs PyTorch for CUDA 12.6, on which ComfyUI
    # turns its fast int8 kernels off (comfy/quant_ops.py) and MiniMax H3, int8 throughout, runs on the slow fallback.
    .run_commands(f"comfy --skip-prompt install --nvidia --cuda-version 13.0 --version {COMFY_VERSION} --skip-manager")
    .env({"HF_XET_HIGH_PERFORMANCE": "1"})
    .run_function(
        download_models,
        kwargs={"models": [(*m, REVISIONS[m.repo]) for m in MODELS], "comfy_dir": config.COMFY_DIR, "cache_dir": config.CACHE_DIR},
        volumes={config.CACHE_DIR: volumes.models},
        secrets=hf_secrets(),
    )
    # After the model layer, so adding a pack does not redo the download. registry-install rather
    # than install: `comfy node install` resolves ids through the Manager's bundled
    # custom-node-list.json, which is a snapshot taken when comfyui-manager was released, so a pack
    # newer than that snapshot is simply not found. It said so and carried on with exit 0, which is
    # how comfyui-krea2-ostris-edit went missing from an image that built and deployed cleanly.
    # registry-install asks api.comfy.org directly and exits non-zero when it cannot, so the build
    # fails instead of the workflow.
    .run_commands(*[f"comfy --skip-prompt node registry-install {pack} --version {v}" for pack, v in NODE_PACKS.items()])
    .run_commands(*[f"git clone -q {url} {config.COMFY_DIR}/custom_nodes/{url.rsplit('/', 1)[-1]}"
                    f" && git -C {config.COMFY_DIR}/custom_nodes/{url.rsplit('/', 1)[-1]} checkout -q {sha}" for url, sha in GIT_PACKS.items()])
    .uv_pip_install(*pinned("insightface", "onnxruntime"))  # the face match (comfy_nodes/studio_face), on the CPU
    .uv_pip_install(*pinned("cryptography"))  # the worker opens and seals the studio's images (seal.py); last, so it rebuilds nothing above
    # Security fixes over what ComfyUI's requirements resolved to: aiohttp is its web server, which faces the internet.
    # Last for the same reason.
    .uv_pip_install(*pinned("aiohttp", "multidict", "certifi"))
    # Enhance (comfy_nodes/studio_video): NVIDIA's video upscaler, from its own index, since PyPI has only a stub that
    # downloads it. It needs libnvidia-ngx, which Modal's hosts do not mount: from the driver package, any recent one does.
    .apt_install("curl", "xz-utils")
    .run_commands(
        f"curl -fsSL -o /tmp/nv.run https://us.download.nvidia.com/XFree86/Linux-x86_64/{NGX_DRIVER}/NVIDIA-Linux-x86_64-{NGX_DRIVER}.run",
        f"echo '{NGX_SHA256}  /tmp/nv.run' | sha256sum -c -",
        "sh /tmp/nv.run --extract-only --target /tmp/nvx",
        f"cp /tmp/nvx/libnvidia-ngx.so.{NGX_DRIVER} /usr/lib/x86_64-linux-gnu/ && ln -sf libnvidia-ngx.so.{NGX_DRIVER} /usr/lib/x86_64-linux-gnu/libnvidia-ngx.so.1 && ldconfig",
        "rm -rf /tmp/nv.run /tmp/nvx",
        f"python -m pip install --no-deps '{NVIDIA_VFX}'",
    )
    # Mounted at container start (copy=False): editing these needs no image rebuild.
    .add_local_dir("comfy_nodes", f"{config.COMFY_DIR}/custom_nodes", copy=False)
    .add_local_python_source("comfy_modal", copy=False)
)
