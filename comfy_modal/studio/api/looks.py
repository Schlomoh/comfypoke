"""The looks at a picture ahead of an edit: what SAM finds, whose faces are where, each person's area, a fitted body,
how alike two faces are; and an idea sorted into the prompt's fields. Each is a job like a render, but outside stop-after (queued=False): it is not the queue's work."""
from fastapi import APIRouter, HTTPException, Request

from .. import graphs
from . import images, inputs
from .runner import start

router = APIRouter()


def _look(kind: str, unet: str, w: int, h: int, prompt: str = "", family: str | None = None) -> dict:
    """A look's job params: the model it runs is shown as its unet, its family is its kind unless stated."""
    return {"kind": kind, "unet": unet, "family": family or kind, "prompt": prompt, "negative": "",
            "width": w, "height": h, "steps": 1, "cfg": 1.0, "seed": 0, "loras": []}


@router.post("/api/mask")
async def mask_preview(request: Request):
    """What SAM 3.1 finds in a picture by `text`, by tapped `points` or by both, as a white-on-black mask
    (graphs.mask), for the phone to add to the mask it paints."""
    body = await images.body(request)
    b64, text = images.image(body), inputs.text(body, "text")
    try:
        w, h = images.png_size(body)
        points = inputs.points(body.get("points") or {}, w, h)
    except (ValueError, TypeError, KeyError) as e:
        raise HTTPException(400, f"malformed image or points: {e}")
    if len(text) > 200 or not (text or points.get("positive")):
        raise HTTPException(400, "say what to find in up to 200 characters, or tap on it")
    params = _look("mask", "sam3.1_multiplex_fp16.safetensors", w, h, text, family="sam")
    return start(body, params, graphs.mask(b64, text, points), queued=False)


@router.post("/api/faces")
async def find_faces(request: Request):
    """Every face on a picture and whose it is (graphs.faces): `people` are the cast as far as telling them apart goes,
    each with a side and maybe a face photo."""
    body = await images.body(request)
    b64 = images.image(body)
    w, h = images.png_size(body)
    raw = body.get("people") or []
    if not isinstance(raw, list) or len(raw) > graphs.FACE_PEOPLE:
        raise HTTPException(400, f"at most {graphs.FACE_PEOPLE} people to tell apart")
    cast = [{"side": inputs.person(x)["side"], "face": x.get("face") and inputs.photo(x["face"])} for x in raw]
    return start(body, _look("faces", "buffalo_l", w, h), graphs.faces(b64, cast), queued=False)


@router.post("/api/areas")
async def find_areas(request: Request):
    """Each person's area as /api/people would find it (graphs.areas): `people` are 1 to 4, each their face's `box` in
    pixels (or none) and the `part` to find, sent back side by side in one image for the phone to show and edit."""
    body = await images.body(request)
    b64 = images.image(body)
    w, h = images.png_size(body)
    raw = body.get("people")
    if not isinstance(raw, list) or not 1 <= len(raw) <= graphs.FACE_PEOPLE:
        raise HTTPException(400, f"send 1 to {graphs.FACE_PEOPLE} people")
    who = [{"box": inputs.box(x, w, h), "part": inputs.part(x)} for x in raw]
    params = _look("areas", "sam3.1_multiplex_fp16.safetensors", w * len(who), h, family="sam")
    return start(body, params, graphs.areas(b64, who), queued=False)


@router.post("/api/body")
async def body_preview(request: Request):
    """One person's body as SAM 3D Body fits it (graphs.body), as depth at the image's size: the person whose face is at
    `box` in pixels, or without one whoever RT-DETR likes best. The phone shows it and sends it back with a dressing,
    which holds to it; dressing never fits one itself."""
    body = await images.body(request)
    b64 = images.image(body)
    w, h = images.png_size(body)
    params = _look("body", "sam_3d_body_dinov3_bf16.safetensors", w, h)
    return start(body, params, graphs.body(b64, inputs.box(body, w, h)), queued=False)


@router.post("/api/face")
async def face_score(request: Request):
    """How much the face in a picture looks like a face photo (graphs.face): a `score` event and no image."""
    body = await images.body(request)
    ref = inputs.photo(body.get("reference"))
    b64 = images.image(body)
    w, h = images.png_size(body)
    return start(body, _look("face", "buffalo_l", w, h), graphs.face(b64, ref), queued=False)


@router.post("/api/write")
async def write(request: Request):
    """What the small language model answers to `text` under the app's `instructions` (graphs.write), as a sealed `text`
    event and no image. The request itself is not sealed, as no prompt is."""
    body = await images.body(request)
    system, said = inputs.text(body, "instructions"), inputs.text(body, "text")
    if not system or not said or len(said) > 2000:
        raise HTTPException(400, "an idea is 1 to 2000 characters")
    return start(body, _look("write", "qwen3vl_4b", 1, 1, said), graphs.write(system, said), queued=False)
