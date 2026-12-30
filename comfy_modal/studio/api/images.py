"""Images, each sent once and referred to by its hash after that, and the request body with them in place.

A find, a body preview and a few dressings of one picture would otherwise upload it each time, over a phone's
connection. Kept in this container's memory, oldest out first; a reference to one that is gone (the container
scaled down in between) is a 410, and the phone uploads it again. They are sealed, so this container cannot read
a PNG's size from its header: the phone states it with the upload (?w=&h=, none for a JPEG face photo). Only the
phone that holds the key could state it wrong, and it could as well send any other picture.
"""
import base64
import hashlib
import os
from collections import OrderedDict

from fastapi import APIRouter, HTTPException, Request

from ... import config, seal
from . import gate

TRANSPORT = os.environ.get(config.TRANSPORT_PUBLIC_ENV, "")  # the worker's public key, which the phone wraps its image key with
TRANSPORT_KID = seal.kid(TRANSPORT) if TRANSPORT else ""
MAX_IMAGE = 40 * 2**20  # base64 characters: a 2048-square PNG is well under half of it
IMAGE_CACHE = config.STUDIO_IMAGE_CACHE_MB * 2**20  # base64 characters
_images: OrderedDict[str, tuple[str, tuple[int, int] | None]] = OrderedDict()  # sha: (sealed image, base64; its size)
_cached = {"bytes": 0}  # the base64 _images holds

router = APIRouter()


@router.get("/api/transport")
async def transport():
    """The public key the phone wraps its image key with, and its id, which the phone sends back with the key."""
    return {"kid": TRANSPORT_KID, "spki": TRANSPORT}


def _size(w: int, h: int) -> tuple[int, int]:
    if not (16 <= w <= 8192 and 16 <= h <= 8192):
        raise HTTPException(400, f"the image is {w}×{h}; 16 to 8192 pixels a side")
    return w, h


@router.post("/api/images")
async def put_image(request: Request, w: int | None = None, h: int | None = None):
    data = await gate.read(request, MAX_IMAGE * 3 // 4)
    if not data:
        raise HTTPException(400, "missing image, or larger than 40 MB")
    if len(data) <= seal.IV + 16:  # iv and tag
        raise HTTPException(400, "not a sealed image")
    sha = hashlib.sha256(data).hexdigest()
    if sha not in _images:
        _images[sha] = (base64.b64encode(data).decode(), _size(w, h) if w is not None and h is not None else None)
        _cached["bytes"] += len(_images[sha][0])
        while _cached["bytes"] > IMAGE_CACHE and len(_images) > 1:
            _cached["bytes"] -= len(_images.popitem(last=False)[1][0])
    _images.move_to_end(sha)
    return {"ref": sha}


async def body(request: Request) -> dict:
    """The request's JSON with every image given as {"ref": sha} replaced by the sealed image itself, and its stated
    size as "<name>_size". `key` must be the phone's image key wrapped for this deploy's worker."""
    body = await gate.json_body(request)
    def stored(v, name: str):
        if not isinstance(v, dict):
            raise HTTPException(400, f"send the {name} as a reference from /api/images, sealed")
        sha = str(v.get("ref", ""))
        if sha not in _images:
            raise HTTPException(410, "the studio no longer has that image: send it again")
        _images.move_to_end(sha)
        return _images[sha]

    for name in ("image", "mask", "blank", "reference", "last", "clip", "next", "place", "person"):
        body.pop(f"{name}_size", None)  # stated with the upload only
        if body.get(name):
            body[name], body[f"{name}_size"] = stored(body[name], name)
    if body.get("references"):
        if not isinstance(body["references"], list):
            raise HTTPException(400, "the references are a list of images")
        body["references"] = [stored(r, "reference")[0] for r in body["references"]]
    for person in [*(body.get("face_people") or []), *(body.get("people") or [])]:
        if not isinstance(person, dict):
            continue
        if person.get("face"):
            person["face"] = stored(person["face"], "face photo")[0]
        for name in ("mask", "body"):  # their area as shown, their fitted body's depth
            if person.get(name):
                person[name], person[f"{name}_size"] = stored(person[name], name)
    key = body.get("key")
    if not isinstance(key, dict) or not isinstance(key.get("key"), str):
        raise HTTPException(400, "the request has no image key")
    if key.get("kid") != TRANSPORT_KID:
        raise HTTPException(412, "the image key was wrapped for an older deploy: fetch /api/transport again")
    return body


def image(body: dict) -> str:
    """The sealed image a request is about, as base64."""
    b64 = str(body.get("image", ""))
    if not b64 or len(b64) > MAX_IMAGE:
        raise HTTPException(400, "missing image, or larger than 40 MB")
    return b64


def png_size(body: dict, name: str = "image") -> tuple[int, int]:
    """The size the phone stated when it uploaded the PNG sent as `name` (put_image)."""
    if not body.get(f"{name}_size"):
        raise HTTPException(400, f"the {name} is not a PNG of known size")
    return tuple(body[f"{name}_size"])
