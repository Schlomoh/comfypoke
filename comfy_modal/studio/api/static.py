"""The app itself: the built studio/dist, index.html revalidated, hashed assets cached."""
import functools
import re
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

STATIC = Path("/root/studio")  # the built studio/dist (studio/endpoint.py)


@functools.cache
def build() -> str:
    """The served app's entry script, which changes with every build: a phone running another one is told to reload."""
    try:
        m = re.search(r'src="/?(assets/[^"]+\.js)"', (STATIC / "index.html").read_text())
    except OSError:
        return ""
    return m.group(1) if m else ""


class _Static(StaticFiles):
    async def get_response(self, path, scope):
        resp = await super().get_response(path, scope)
        resp.headers["Cache-Control"] = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
        return resp


def mount(api: FastAPI):
    api.mount("/", _Static(directory=STATIC, html=True, check_dir=False), name="app")  # checked lazily, so tests can import this
