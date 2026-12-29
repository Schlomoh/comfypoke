"""The route that makes a clip (graphs.animate), a job of the queue like a render."""
from fastapi import APIRouter, HTTPException, Request

from ...catalog import MODELS as CATALOG
from .. import graphs
from . import images, inputs
from .runner import start

router = APIRouter()


def offered() -> dict | None:
    """The video model as the app offers it, or None in a deploy without it (catalog.py). Apart from the image families:
    a LoRA can be made for it, an image cannot be rendered with it."""
    if not any(m.file.endswith(graphs.H3) for m in CATALOG):
        return None
    return {"id": graphs.VIDEO_FAMILY, "label": "MiniMax H3", "unet": graphs.H3, "seconds": list(graphs.LENGTHS), "keep": graphs.KEEP,
            "qualities": [{"id": k, "label": q["label"], "steps": q["steps"]} for k, q in graphs.QUALITY.items()]}


@router.post("/api/animate")
async def animate(request: Request):
    """`prompt` says what happens and `sound` what is heard (may be empty). With `image`, the clip starts on it and has
    its shape; without, the shape is `width` to `height`. `seconds`, `quality` and `loras` as graphs.LENGTHS, QUALITY and
    a render's. The clip and its first frame come back sealed, as events `video` and `image`."""
    body = await images.body(request)
    if not offered():
        raise HTTPException(400, "this deploy has no video model")
    text, sound = inputs.text(body, "prompt"), inputs.text(body, "sound")
    if not text:
        raise HTTPException(400, "say what happens in the clip")
    keep = graphs.KEEP if body.get("keep") is None else inputs.text(body, "keep")
    seconds, quality = body.get("seconds"), body.get("quality")
    if isinstance(seconds, bool) or not isinstance(seconds, int) or seconds not in graphs.LENGTHS:
        raise HTTPException(400, f"a clip is one of {list(graphs.LENGTHS)} seconds long")
    if not isinstance(quality, str) or quality not in graphs.QUALITY:
        raise HTTPException(400, f"quality is one of {list(graphs.QUALITY)}")
    b64 = images.image(body) if body.get("image") else None
    try:
        w, h = images.png_size(body) if b64 else (int(body["width"]), int(body["height"]))
    except (KeyError, TypeError, ValueError):
        raise HTTPException(400, "a clip from words needs a width and a height")
    if not (0 < w <= 8192 and 0 < h <= 8192 and 1 / 3 <= w / h <= 3):  # 8192: an image's own cap (images.py)
        raise HTTPException(400, "a clip's sides are at most 8192, and at most 3 to 1")
    w, h = graphs.canvas(w, h)
    loras, seed = inputs.loras(body.get("loras")), inputs.seed(body.get("seed"))
    params = {"kind": "animate", "unet": graphs.H3, "family": graphs.VIDEO_FAMILY, "prompt": text, "negative": "",
              "width": w, "height": h, "steps": graphs.QUALITY[quality]["steps"], "cfg": 1.0, "seed": seed,
              "loras": [{"name": n, "strength": s} for n, s in loras],
              "video": {"seconds": seconds, "quality": quality, "sound": sound, **({"keep": keep} if b64 else {})}}  # kept with the clip as it is (Render.video)
    return start(body, params, graphs.animate(text, sound, w, h, seconds, seed, quality, loras, b64, keep))
