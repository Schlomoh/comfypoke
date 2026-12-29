"""The route that makes a clip (graphs.animate), a job of the queue like a render."""
from fastapi import APIRouter, HTTPException, Request

from .. import graphs
from . import images, inputs
from .runner import start

router = APIRouter()


@router.post("/api/animate")
async def animate(request: Request):
    """`prompt` says what happens and `sound` what is heard (may be empty). With `image`, the clip starts on it and has
    its shape; without, the shape is `width` to `height`. `seconds`, `quality` and `loras` as graphs.LENGTHS, QUALITY and
    a render's. The clip and its first frame come back sealed, as events `video` and `image`."""
    body = await images.body(request)
    text, sound = str(body.get("prompt", "")).strip(), str(body.get("sound", "")).strip()
    if not text:
        raise HTTPException(400, "say what happens in the clip")
    if len(text) > inputs.MAX_PROMPT or len(sound) > inputs.MAX_PROMPT:
        raise HTTPException(400, f"the prompt and the sound are up to {inputs.MAX_PROMPT} characters each")
    seconds, quality = body.get("seconds"), body.get("quality")
    if isinstance(seconds, bool) or not isinstance(seconds, int) or seconds not in graphs.LENGTHS:
        raise HTTPException(400, f"a clip is one of {list(graphs.LENGTHS)} seconds long")
    if not isinstance(quality, str) or quality not in graphs.QUALITY:
        raise HTTPException(400, f"quality is one of {list(graphs.QUALITY)}")
    b64 = images.image(body) if body.get("image") else None
    try:
        w, h = images.png_size(body) if b64 else (int(body["width"]), int(body["height"]))
    except (KeyError, TypeError, ValueError, OverflowError):
        raise HTTPException(400, "a clip from words needs a width and a height")
    if not (w > 0 and h > 0 and 1 / 3 <= w / h <= 3):
        raise HTTPException(400, f"a clip's sides are at most 3 to 1; this is {w}×{h}")
    w, h = graphs.canvas(w, h)
    loras, seed = inputs.loras(body.get("loras")), inputs.seed(body.get("seed"))
    params = {"kind": "animate", "unet": graphs.H3, "family": graphs.VIDEO_FAMILY, "prompt": text, "sound": sound, "negative": "",
              "width": w, "height": h, "steps": graphs.QUALITY[quality]["steps"], "cfg": 1.0, "seed": seed,
              "loras": [{"name": n, "strength": s} for n, s in loras], "seconds": seconds, "quality": quality}
    return start(body, params, graphs.animate(text, sound, w, h, seconds, seed, quality, loras, b64))
