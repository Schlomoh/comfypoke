"""Download a model into the models volume from Modal's side (comfy_modal/fetch.py): the file goes from Civitai or
Hugging Face to the volume directly, not through this laptop.

The token never leaves this laptop but for its own host, which is asked where the file is (comfy_modal/links.py). The
signed, short-lived URL it answers with is what Modal gets.

    uv run tools/fetch.py <download url> <folder> [--auth CIVITAI_TOKEN|HF_TOKEN] [--name file.safetensors] [--allow-pickle] [--h3]

tools/sync.sh civitai|hf resolve a model page or id into the download URL and call this."""
import argparse
import os
import sys
import time
from urllib.parse import urlparse

import modal

from render import REPO, config

from comfy_modal import links  # render puts the repo on the path


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("url")
    ap.add_argument("folder", help="models/ subfolder: loras, diffusion_models, checkpoints, ...")
    ap.add_argument("--auth", choices=sorted(config.TOKEN_HOSTS), help="environment variable holding the token")
    ap.add_argument("--name", help="file name to save as (default: what the server calls it)")
    ap.add_argument("--allow-pickle", action="store_true", help=f"accept a file that is not {' or '.join(config.SAFE_MODEL_TYPES)}")
    ap.add_argument("--h3", action="store_true", help="made for MiniMax H3: a LoRA or a checkpoint for the studio's Video mode")
    a = ap.parse_args()

    env = dict(line.split("=", 1) for line in (REPO / ".env").read_text().splitlines() if "=" in line) if (REPO / ".env").exists() else {}
    url = a.url
    if a.auth:
        mirrors = os.environ.get("CIVITAI_HOSTS") or env.get("CIVITAI_HOSTS", "")
        hosts = links.hosts(a.auth, mirrors if a.auth == "CIVITAI_TOKEN" else "")
        if not links.trusted(url, hosts):
            sys.exit(f"refusing to send {a.auth} to {urlparse(url).hostname or url!r}: only https to {', '.join(sorted(hosts))}"
                     + (" (add a mirror you trust with CIVITAI_HOSTS=<host> in .env)" if a.auth == "CIVITAI_TOKEN" else ""))
        token = os.environ.get(a.auth) or env.get(a.auth, "").strip()
        if not token:
            sys.exit(f"set {a.auth} (or add it in the console under Tokens)")
        try:
            url = links.signed_url(url, token, hosts)
        except links.LinkError as e:
            sys.exit(str(e))

    fetch = modal.Function.from_name(config.APP_NAME, "fetch")
    start = time.time()
    last = ""
    for line in fetch.remote_gen(url, a.folder, a.name, a.allow_pickle, **({"h3": True} if a.h3 else {})):
        print(line, flush=True)
        last = line
    if last.startswith("done "):
        print(f"in {a.folder} after {time.time() - start:.0f} s; reload the GUI or the studio's model list to see it")
