"""Model downloads that stay in the data center: a small CPU function with the models volume mounted pulls a file
from Civitai or Hugging Face straight into extra/<folder>/, so a 12 GB checkpoint never crosses the laptop's
connection twice. tools/fetch.py calls `fetch` (tools/sync.sh civitai|hf and the console do), the studio `download`
(studio/api/downloads.py). Neither takes a token: the caller turns a download that needs one into the signed link the
host redirects to (links.py), and only that link, which opens that one file for a while, is a call input here. New files appear in the GUI's and the studio's model lists
like hand-uploaded ones (comfy_nodes/extra_models)."""
import contextlib
import re
import time
from pathlib import Path
from urllib.parse import unquote, urlparse

import modal

from . import config, volumes
from .app import app

image = modal.Image.debian_slim(python_version="3.12").uv_pip_install("requests").add_local_python_source("comfy_modal", copy=False)

FOLDER = re.compile(r"^[a-z0-9_]+$")  # a models/ subfolder: loras, diffusion_models, checkpoints...
CHUNK = 16 * 2**20
OPTIONS = dict(image=image, volumes={config.CACHE_DIR: volumes.models}, cpu=1, memory=1024, timeout=3 * 3600)


def _name(response, url: str) -> str:
    """The file's name: the server's Content-Disposition, else the URL's last part."""
    cd = response.headers.get("content-disposition", "")
    m = re.search(r"filename\*=UTF-8''([^;]+)", cd) or re.search(r'filename="?([^";]+)"?', cd)
    name = unquote(m.group(1)) if m else Path(urlparse(response.url or url).path).name
    name = Path(name.strip()).name  # never a path
    if not name or name.startswith("."):
        raise ValueError(f"no usable file name from {url}")
    return name


def _pull(url: str, folder: str, name: str | None, allow_pickle: bool, h3: bool, every: float):
    """Streams `url` to extra/<folder>/<name> on the models volume, yielding (name, bytes so far, bytes in all or 0) at the
    start, `every` so many seconds, before it is put in place and once it is saved. It is <name>.part until then, and gone
    if it fails or the caller stops asking, so half a file is never listed. Only config.SAFE_MODEL_TYPES, unless allow_pickle."""
    import requests

    if not FOLDER.match(folder):
        raise ValueError(f"not a models folder: {folder!r}")
    with requests.get(url, stream=True, timeout=60) as r:
        r.raise_for_status()
        name = Path(name).name if name else _name(r, url)
        name = config.h3_name(name) if h3 else name
        if not allow_pickle and not name.lower().endswith(config.SAFE_MODEL_TYPES):
            raise ValueError(f"{name} is not {' or '.join(config.SAFE_MODEL_TYPES)}: a pickle can run code when it is "
                             "loaded. Pass --allow-pickle if you trust it.")
        dest = Path(config.CACHE_DIR, config.CONTAINER_ENV["COMFY_EXTRA_MODELS"], folder)
        dest.mkdir(parents=True, exist_ok=True)
        part = dest / f"{name}.part"
        total, done = int(r.headers.get("content-length") or 0), 0
        shown = time.time()
        yield name, 0, total
        try:
            with open(part, "wb") as f:
                for chunk in r.iter_content(CHUNK):
                    f.write(chunk)
                    done += len(chunk)
                    if time.time() - shown > every:
                        shown = time.time()
                        yield name, done, total
            if total and done != total:
                raise OSError(f"the connection ended after {done} of {total} bytes")
            yield name, done, total
            part.replace(dest / name)
        finally:
            part.unlink(missing_ok=True)
    volumes.models.commit()
    yield name, done, total


@app.function(**OPTIONS)
def fetch(url: str, folder: str, name: str | None = None, allow_pickle: bool = False, h3: bool = False):
    """Yields what the command line prints; the last line is "done <name> <bytes>"."""
    start, done = time.time(), 0
    for name, done, total in _pull(url, folder, name, allow_pickle, h3, every=5):
        if not done:
            yield f"downloading {name}" + (f" ({total / 2**30:.2f} GB)" if total else "")
        else:
            yield f"  {done / 2**30:.2f}" + (f" of {total / 2**30:.2f}" if total else "") + f" GB, {done / max(time.time() - start, 0.1) / 2**20:.0f} MB/s"
    yield f"done {name} {done}"


@app.function(**OPTIONS)
def download(ticket: str, url: str, folder: str, name: str):
    """The studio's download: a call of its own, so it outlives the phone and the studio's container. In config.DOWNLOADS
    the studio writes `ticket` and this function only its progress, under a key of its own: once the studio strikes the
    ticket, nothing here brings it back, and the download stops."""
    import requests

    book = modal.Dict.from_name(config.DOWNLOADS, create_if_missing=True)
    start, said, progress = time.time(), {}, config.download_progress(ticket)

    def note(**more) -> bool:
        if book.get(ticket) is None:
            book.pop(progress, None)
            return False
        said.update(more, at=time.time())
        book.put(progress, said)
        return True
    try:
        with contextlib.closing(_pull(url, folder, name, False, False, every=2)) as steps:  # closed early, it takes its .part along
            for _, done, total in steps:
                if not note(done=done, total=total, rate=done / max(time.time() - start, 0.1)):
                    return
        note(state="done")
    except Exception as e:
        why = str(e)[:300]
        if isinstance(e, requests.RequestException):  # its text has the signed link in it
            why = f"the site answered HTTP {e.response.status_code}" if e.response is not None else f"the connection broke ({type(e).__name__})"
        note(state="failed", error=why)
        print(f"{name} failed: {why}")
