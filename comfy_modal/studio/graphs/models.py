"""The model families the studio renders with and the files it knows: what a model file is listed and checked as."""
import re

from ...catalog import MODELS as CATALOG

FAMILIES = {
    "krea2": {"label": "Krea 2", "clip": ("qwen3vl_4b_bf16.safetensors", "krea2"), "vae": "qwen_image_vae.safetensors",
              "latent": "EmptyLatentImage", "sampler": "euler", "steps": 8, "cfg": 1.0},
    "zimage": {"label": "Z-Image", "clip": ("qwen_3_4b.safetensors", "lumina2"), "vae": "ae.safetensors",
               "latent": "EmptySD3LatentImage", "sampler": "res_multistep", "steps": 8, "cfg": 1.0, "shift": 3},
}


# Files the studio has been run with, and the settings they were made for. Anything else on the
# volume is listed as unverified, with its family guessed from the name.
VERIFIED = {
    "krea2_turbo_bf16.safetensors": {"family": "krea2", "steps": 8, "cfg": 1.0},
    "krea2_raw_bf16.safetensors": {"family": "krea2", "steps": 52, "cfg": 3.5},
    "z_image_turbo_bf16.safetensors": {"family": "zimage", "steps": 8, "cfg": 1.0},
}


# Catalog files in diffusion_models no family can run: a detector, an upscaler, a video model, and FLUX.2 klein,
# whose sampling (Flux2Scheduler, CFGGuider) is a graph of its own.
NO_FAMILY = ("rt_detr", "seedvr2", "minimax_h3", "flux-2")


# The diffusion model's loader node, by file extension. A new format is one entry here plus its
# node pack in catalog.NODE_PACKS; the studio's listing and validation read the extensions from here.
LOADERS = {
    ".safetensors": ("UNETLoader", {"weight_dtype": "default"}),
    ".gguf": ("UnetLoaderGGUF", {}),  # comfyui-gguf-reboot (catalog.NODE_PACKS)
}


MODEL_EXTENSIONS = tuple(LOADERS)


UPSCALE_MEGAPIXELS = (2, 4, 8)  # 4 MP is 2048 square; 8 is about 2.8K; SeedVR2 7B fits all three on an L40S with tiled VAE



def guess(file: str) -> str:
    name = file.lower()
    return "zimage" if re.search(r"z[_-]?image|(^|[_\-. ])zit([_\-. ]|$)", name) else "krea2"


def describe(file: str) -> dict:
    v = VERIFIED.get(file)
    family = v["family"] if v else guess(file)
    f = FAMILIES[family]
    return {"file": file, "family": family, "verified": bool(v), "steps": (v or f)["steps"], "cfg": (v or f)["cfg"]}


def shipped(folder: str) -> list[str]:
    """The names of the files the deploy itself puts into a models folder."""
    return [m.name or m.file.rsplit("/", 1)[-1] for m in CATALOG if m.folder == folder]


def catalog_files() -> list[str]:
    return [f for f in shipped("diffusion_models") if not any(k in f for k in NO_FAMILY)]
