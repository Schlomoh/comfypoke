"""Models from Civitai and Hugging Face onto the volume, from the phone. The download is a Modal call of its own
(fetch.download) that writes how far it is into a Modal Dict, so neither the phone nor this container has to wait for it.

A token comes with the request that needs it and goes to its own site only (links.py): it is not kept, logged or passed on."""
import asyncio
import logging
import re
import time
import uuid

import modal
from fastapi import APIRouter, HTTPException, Request

from ... import config, links
from .. import graphs
from . import gate, inputs, renders, sources

STALE = 180  # seconds without a word from a download that says so every 2: its container is gone
QUIET = 1800  # but it says nothing until it has a container, nor while a finished file is saved
_starting = asyncio.Lock()  # what is on the list is looked at and added to by one request at a time
router = APIRouter()


def _book():
    return modal.Dict.from_name(config.DOWNLOADS, create_if_missing=True)


def _token(body: dict, site: str) -> str | None:
    """The token sent along, which names the site it is for: one for the other site is refused, not passed on."""
    token = body.get("token")
    if token is None:
        return None
    value = token.get("value") if isinstance(token, dict) else None
    if not isinstance(value, str) or not re.fullmatch(r"[\x21-\x7e]{1,500}", value):
        raise HTTPException(400, "that is no token")
    if token.get("site") != site:
        raise HTTPException(400, "that token is for another site than the link")
    return value


async def _asked(what, *args):
    """A question to one of the sites, in a thread; what it says no to is a 400 with the reason."""
    try:
        return await asyncio.to_thread(what, *args)
    except links.LinkError as e:
        raise HTTPException(400, str(e))
    except (KeyError, TypeError, ValueError, AttributeError):
        logging.exception("studio: a model site answered something unexpected")
        raise HTTPException(400, "the site's answer was not what was expected")


async def _listed() -> list[dict]:
    now, out = time.time(), []
    book = {k: v async for k, v in _book().items.aio()}
    for ticket, entry in book.items():
        if "name" not in entry:
            continue  # a download's progress, listed with its ticket
        said = book.get(config.download_progress(ticket), {})
        d = {"done": 0, "total": 0, "rate": 0, "state": "running", "error": None, "at": entry["started"], **said, **entry}
        moving = 0 < d["done"] < d["total"]
        if d["state"] == "running" and now - d["at"] > (STALE if moving else QUIET):
            d.update(state="failed", error="it stopped: start it again")
        out.append({"id": ticket, **{k: d[k] for k in ("name", "kind", "state", "done", "total", "rate", "error", "started")}})
    return sorted(out, key=lambda d: d["started"])


async def _strike(ticket: str):
    for key in (ticket, config.download_progress(ticket)):
        await _book().pop.aio(key, None)


@router.get("/api/downloads")
async def downloads():
    return {"downloads": await _listed()}


@router.post("/api/downloads/find")
async def find(request: Request):
    """What `link` leads to (sources.find): its title, what it was made for, its files and its trigger words."""
    body = await gate.json_body(request)
    link = inputs.text(body, "link")
    token = _token(body, await _asked(sources.site, link))
    return await _asked(sources.find, link, token)


async def _enter(name: str, kind: str) -> str:
    """Puts a download on the list, if there is room and the file is not there yet; its ticket."""
    folder = sources.KINDS[kind]
    async with _starting:
        listed = await _listed()
        going = [d for d in listed if d["state"] == "running"]
        if any(d["name"] == name for d in going):
            raise HTTPException(409, f"{name} is being downloaded already")
        if len(going) >= config.STUDIO_MAX_DOWNLOADS:
            raise HTTPException(429, f"{config.STUDIO_MAX_DOWNLOADS} downloads at once: wait for one to finish")
        if name in await renders.uploads(folder, config.SAFE_MODEL_TYPES) or name in graphs.shipped(folder):
            raise HTTPException(409, f"{name} is on the volume already")
        for d in listed:
            if d["name"] == name:  # an earlier try, which ended
                await _strike(d["id"])
        ticket = str(uuid.uuid4())
        await _book().put.aio(ticket, {"name": name, "kind": kind, "started": time.time()})
    return ticket


@router.post("/api/downloads")
async def start(request: Request):
    """Starts downloading a file `find` listed: its `url`, saved as `name` where its `kind` goes; `h3`: made for MiniMax H3,
    which its name then says (config.is_h3)."""
    body = await gate.json_body(request)
    url, name, kind = inputs.text(body, "url"), inputs.text(body, "name"), inputs.text(body, "kind")
    if kind not in sources.KINDS:
        raise HTTPException(400, f"a download is one of {list(sources.KINDS)}")
    if not name.lower().endswith(config.SAFE_MODEL_TYPES) or name.startswith(".") or len(name) > 200 or re.search(r"[/\\\x00-\x1f]", name):
        raise HTTPException(400, f"not a file name of {' or '.join(config.SAFE_MODEL_TYPES)}")
    if kind == "lora" and name.lower().endswith(".gguf"):
        raise HTTPException(400, "a .gguf is a checkpoint, never a LoRA")
    name = config.h3_name(name) if body.get("h3") is True else name
    site = await _asked(sources.site, url)
    allowed, token = sources.hosts(site), _token(body, site)
    if not links.trusted(url, allowed):
        raise HTTPException(400, "downloads come from civitai.com and huggingface.co only")
    ticket = await _enter(name, kind)
    try:
        signed = await _asked(links.signed_url, url, token, allowed)
        await modal.Function.from_name(config.APP_NAME, "download").spawn.aio(ticket, signed, sources.KINDS[kind], name)
    except BaseException:  # the phone hanging up included
        await _strike(ticket)
        raise
    return {"id": ticket, "name": name}


@router.delete("/api/downloads/{ticket}")
async def forget(ticket: str):
    """Takes a download off the list, which stops one that is running (fetch.download)."""
    await _strike(ticket)
    return {"ok": True}
