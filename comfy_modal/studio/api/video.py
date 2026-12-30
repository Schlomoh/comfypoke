"""The route that makes a clip (graphs.animate), a job of the queue like a render."""
from fastapi import APIRouter, HTTPException, Request

from ... import config
from ...catalog import MODELS as CATALOG
from .. import graphs
from . import images, inputs
from .runner import start

router = APIRouter()


def _references() -> bool:
    """Whether this deploy has what a clip from references needs (catalog.py)."""
    return all(any(m.file.endswith(f) for m in CATALOG) for f in (graphs.REF, graphs.REF_TURBO[0]))


def offered(checkpoints: list[str] = (), loras: list[str] = ()) -> dict | None:
    """The video model as the app offers it, or None in a deploy without it (catalog.py). Apart from the image families:
    a LoRA can be made for it, an image cannot be rendered with it. `checkpoints` and `loras`: the volume's files, of which
    those for H3 are listed (config.is_h3); one that has a turbo merged in is known by its name too."""
    if not any(m.file.endswith(graphs.H3) for m in CATALOG):
        return None
    own = [graphs.H3, *([graphs.REF] if _references() else [])]
    files = [*own, *(f for f in checkpoints if config.is_h3(f) and f not in own)]
    return {"id": graphs.VIDEO_FAMILY, "label": "MiniMax H3", "unet": graphs.H3, "seconds": list(graphs.LENGTHS), "first_frame": graphs.FIRST_FRAME, "both_frames": {s: graphs.both_frames(s) for s in graphs.LENGTHS},
            "models": [{"file": f, "verified": f in own, "turbo": "turbo" in f.lower(), **config.h3_modes(f)} for f in files],
            "loras": [f for f in loras if config.is_h3(f)], "samplers": list(graphs.SAMPLERS), "schedulers": list(graphs.SCHEDULERS),
            "references": {"unet": graphs.REF, "max": graphs.MAX_REFERENCES} if _references() else None, "max_steps": graphs.MAX_STEPS, "enhance": True, "enhance_both": graphs.BOTH_UP_TO,
            "extend": {"lengths": {n: frames / graphs.FPS for n, frames in graphs.LENGTHS.items()}, "overlap": graphs.EDGE / graphs.FPS, "longest": graphs.LONGEST}, "qualities": [{"id": k, **q} for k, q in graphs.QUALITY.items()]}


def _run(body: dict, references: bool) -> graphs.Run:
    steps, turbo = body.get("steps"), body.get("turbo")
    if isinstance(steps, bool) or not isinstance(steps, int) or not 1 <= steps <= graphs.MAX_STEPS:
        raise HTTPException(400, f"steps must be 1 to {graphs.MAX_STEPS}")
    if not isinstance(turbo, bool):
        raise HTTPException(400, "turbo is on or off")
    run = graphs.Run(inputs.text(body, "unet") or (graphs.REF if references else graphs.H3), steps, turbo, inputs.text(body, "sampler") or graphs.SAMPLERS[0],
                     inputs.text(body, "scheduler") or graphs.SCHEDULERS[0])
    inputs.model_file(run.unet)
    if not config.is_h3(run.unet):
        raise HTTPException(400, f"not an H3 checkpoint by its name: {run.unet!r} (tools/sync.sh --h3 adds one)")
    if not config.h3_modes(run.unet)["references" if references else "frames"]:
        raise HTTPException(400, f"{run.unet} makes clips from {'words or an image' if references else 'references'}, by its name: pick another checkpoint")
    if run.sampler not in graphs.SAMPLERS or run.scheduler not in graphs.SCHEDULERS:
        raise HTTPException(400, f"the sampler is one of {list(graphs.SAMPLERS)} and the scheduler one of {list(graphs.SCHEDULERS)}")
    return run


def _seconds(body: dict) -> int:
    seconds = body.get("seconds")
    if isinstance(seconds, bool) or not isinstance(seconds, int) or seconds not in graphs.LENGTHS:
        raise HTTPException(400, f"a clip is one of {list(graphs.LENGTHS)} seconds long")
    return seconds


def _params(kind: str, text: str, script: str, size: tuple[int, int], seconds: int, seed: int, loras: list, run: graphs.Run) -> dict:
    """What the phone keeps with the clip as it is (Render, and Render.video)."""
    return {"kind": kind, "unet": run.unet, "family": graphs.VIDEO_FAMILY, "prompt": text, "negative": "",
            "width": size[0], "height": size[1], "steps": run.steps, "cfg": 1.0, "seed": seed,
            "loras": [{"name": n, "strength": s} for n, s in loras],
            "video": {"seconds": seconds, "turbo": run.turbo, "sampler": run.sampler, "scheduler": run.scheduler, "script": script}}


@router.post("/api/animate")
async def animate(request: Request):
    """`script` is what H3 reads and `prompt` the same in short, for the library. With `image`, the clip starts on it and has
    its shape, and may end on `last`; without, the shape is `width` to `height`, and `references` may be
    images the script calls <Picture 1> and on. `seconds` as graphs.LENGTHS, `loras` as a
    render's, and `unet`, `steps`, `turbo`, `sampler` and `scheduler` as graphs.Run. The clip and its first frame come back sealed, as events `video` and `image`."""
    body = await images.body(request)
    if not offered():
        raise HTTPException(400, "this deploy has no video model")
    text, script = inputs.text(body, "prompt"), inputs.text(body, "script")
    if not script:
        raise HTTPException(400, "say what happens in the clip")
    references = body.get("references") or []
    if references and (body.get("image") or not _references() or len(references) > graphs.MAX_REFERENCES):
        raise HTTPException(400, f"a clip takes up to {graphs.MAX_REFERENCES} references in place of a start image, in a deploy with H3's reference model")
    seconds, run = _seconds(body), _run(body, bool(references))
    b64 = images.image(body) if body.get("image") else None
    last = body.get("last")
    if last and not b64:
        raise HTTPException(400, "a clip ends on an image only when it starts from one")
    try:
        w, h = images.png_size(body) if b64 else (int(body["width"]), int(body["height"]))
    except (KeyError, TypeError, ValueError):
        raise HTTPException(400, "a clip from words needs a width and a height")
    if not (0 < w <= 8192 and 0 < h <= 8192 and 1 / 3 <= w / h <= 3):  # 8192: an image's own cap (images.py)
        raise HTTPException(400, "a clip's sides are at most 8192, and at most 3 to 1")
    w, h = graphs.canvas(w, h)
    loras, seed = inputs.loras(body.get("loras")), inputs.seed(body.get("seed"))
    params = _params("animate", text, script, (w, h), seconds, seed, loras, run)
    params["video"] |= {**({"references": len(references)} if references else {}), **({"ends": True} if last else {})}
    return start(body, params, graphs.animate(script, w, h, seconds, seed, loras, b64, run, references, last))


@router.post("/api/enhance")
async def enhance(request: Request):
    """A finished `clip` made `sharper` (1080p), `smoother` (twice the frames) or both (graphs.enhance): the clip and its
    first frame come back as one from /api/animate does. `seconds` is only passed on, for the record."""
    body = await images.body(request)
    clip = str(body.get("clip") or "")
    if not clip:
        raise HTTPException(400, "send the clip to enhance")
    sharper, smoother = body.get("sharper"), body.get("smoother")
    if not isinstance(sharper, bool) or not isinstance(smoother, bool) or not (sharper or smoother):
        raise HTTPException(400, "say whether to make it sharper, smoother or both")
    w, h = images.png_size(body, "clip")
    if not (64 <= w <= 4096 and 64 <= h <= 4096):
        raise HTTPException(400, "a clip to enhance is 64 to 4096 on a side")
    if sharper and smoother and isinstance(body.get("seconds"), (int, float)) and body["seconds"] > graphs.BOTH_UP_TO:
        raise HTTPException(400, f"sharper and smoother at once goes up to {graphs.BOTH_UP_TO} seconds: pick one")
    w, h = graphs.enhanced(w, h) if sharper else (w, h)
    params = {"kind": "enhance", "unet": "enhance", "family": "enhance", "prompt": "", "negative": "", "width": w, "height": h, "steps": 1,
              "cfg": 1.0, "seed": 0, "loras": [], "video": {"seconds": body.get("seconds")}}
    return start(body, params, graphs.enhance(clip, w, h, sharper, smoother))


def _stop(body: dict, clip: str, picture: str) -> graphs.Stop | None:
    if body.get(clip) and body.get(picture):
        raise HTTPException(400, f"a part has the {clip} or the {picture} on one side, not both")
    return graphs.Stop(str(body.get(clip) or body[picture]), bool(body.get(clip))) if body.get(clip) or body.get(picture) else None


@router.post("/api/extend")
async def extend(request: Request):
    """A part of `seconds` made to go with finished clips, and joined to them as one (graphs.part): after `clip`, before `next`, or
    between the two; on the side without a clip it may begin on `image` or end on `last`. `reference` is a picture of who is in it. `script` is what happens in it; the
    rest as /api/animate, whose events it comes back as. How long the clips are only the phone knows."""
    body = await images.body(request)
    if not offered():
        raise HTTPException(400, "this deploy has no video model")
    before, after = _stop(body, "clip", "image"), _stop(body, "next", "last")
    script, sizes = inputs.text(body, "script"), {images.png_size(body, name) for name in ("clip", "next") if body.get(name)}
    if not sizes or not script:
        raise HTTPException(400, "send a clip and what happens in the part")
    if len(sizes) > 1:
        raise HTTPException(400, "the two clips are not the same size")
    [size] = sizes
    if not graphs.drawn_at(*size):
        raise HTTPException(400, "only a clip as H3 made it can go on: one made sharper is another size")
    reminder = str(body.get("reference") or "") or None
    seconds, run, seed, loras = _seconds(body), _run(body, bool(reminder)), inputs.seed(body.get("seed")), inputs.loras(body.get("loras"))
    params = _params("extend", inputs.text(body, "prompt"), script, size, seconds, seed, loras, run)
    return start(body, params, graphs.part(script, *size, seconds, seed, loras, run, before, after, reminder))
