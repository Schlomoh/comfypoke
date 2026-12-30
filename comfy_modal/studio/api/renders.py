"""The routes that make an image: a render, an upscale, a repaint and People, each a job of the queue (stop-after
counts them), and the models they can use."""
import modal
from fastapi import APIRouter, HTTPException, Request

from ... import config
from .. import graphs
from . import images, inputs, video
from .runner import start

router = APIRouter()


async def uploads(folder: str, extensions: tuple[str, ...] = (".safetensors",)) -> list[str]:
    """Files put on the models volume with tools/sync.sh (extra/<folder>), listed without waking the GPU."""
    try:
        entries = await modal.Volume.from_name(config.VOLUME_MODELS).listdir.aio(f"{config.CONTAINER_ENV['COMFY_EXTRA_MODELS']}/{folder}")
    except modal.exception.NotFoundError:  # nothing uploaded to that folder yet
        return []
    return sorted(e.path.rsplit("/", 1)[-1] for e in entries if e.path.endswith(extensions))


@router.get("/api/models")
async def models():
    checkpoints, loras = await uploads("diffusion_models", graphs.MODEL_EXTENSIONS), await uploads("loras")
    files = dict.fromkeys([*graphs.VERIFIED, *graphs.catalog_files(), *(f for f in checkpoints if not config.is_h3(f))])
    listed = sorted((graphs.describe(f) for f in files), key=lambda m: (not m["verified"], m["file"].lower()))
    return {"models": listed, "families": [{"id": k, **{x: f[x] for x in ("label", "steps", "cfg")}} for k, f in graphs.FAMILIES.items()],
            "loras": loras, "pictures": list(graphs.PICTURES_FAMILIES), "video": video.offered(checkpoints, loras)}


@router.post("/api/generate")
async def generate(request: Request):
    body = await images.body(request)
    p = inputs.params(body)
    finish = inputs.finish(body.get("finish"), p["prompt"], p["seed"])
    reference = inputs.reference(body, (finish or p)["family"])  # the head swap runs on the last pass's model
    pictures = inputs.pictures(body, p["family"])
    p["reference"] = bool(reference)
    p["face_pass"] = None if reference or (pictures and pictures.person) else inputs.face_pass(body.get("face_pass"))  # a face photo says how the face looks: the pass would redraw it without
    people = inputs.face_people(body.get("face_people")) if p["face_pass"] else None
    # what edits and retouches of this render run with by default: its last pass (setup.passOf)
    p["finish"] = finish and {k: finish[k] for k in ("unet", "family", "steps", "cfg", "denoise")} | {
        "loras": [{"name": n, "strength": w} for n, w in finish["loras"]]}
    prompt = graphs.graph(p["family"], p["unet"], p["prompt"], p["negative"], p["width"], p["height"], p["seed"], p["steps"], p["cfg"],
                          [(x["name"], x["strength"]) for x in p["loras"]], reference, finish, p["face_pass"], people,
                          inputs.face_side(body.get("face_side")) or (inputs.reference_at(body.get("reference_at")) if reference else None),
                          pictures=pictures)
    return start(body, p, prompt)


@router.post("/api/upscale")
async def upscale(request: Request):
    """SeedVR2 to a megapixel size, with an optional prompt retouch first (graphs.upscale). The phone
    sends the image itself; with `retouch`, the settings it was made with plus a prompt and strength."""
    body = await images.body(request)
    b64 = images.image(body)
    try:
        w, h = images.png_size(body)
        mp = float(body.get("megapixels", 4))
        seed = inputs.seed(body.get("seed"))
    except (ValueError, TypeError) as e:
        raise HTTPException(400, f"malformed image or number: {e}")
    if mp not in graphs.UPSCALE_MEGAPIXELS:
        raise HTTPException(400, f"megapixels must be one of {graphs.UPSCALE_MEGAPIXELS}")
    if w * h >= mp * 1024 * 1024:
        raise HTTPException(400, f"the image is {w}×{h}, already {mp} MP or more; pick a larger size")
    retouch = None
    if body.get("retouch"):
        r = body["retouch"]
        if not isinstance(r, dict):
            raise HTTPException(400, "retouch must be an object")
        if w * h > 2048 * 2048:  # the retouch samples at the image's own size, where these models stop working well
            raise HTTPException(400, f"a touch-up works on images up to 4 MP; this one is {w}×{h}. Upscale it without one.")
        p = inputs.params({**r, "width": 1024, "height": 1024, "seed": seed})  # same checks as a render; the size is the image's
        try:
            denoise = float(r.get("denoise", 0.3))
        except (TypeError, ValueError) as e:
            raise HTTPException(400, f"malformed strength: {e}")
        if not 0.05 <= denoise <= 0.8:
            raise HTTPException(400, "retouch strength must be between 0.05 and 0.8")
        retouch = {**inputs.retouch(p), "denoise": denoise}
    s = (mp * 1024 * 1024 / (w * h)) ** 0.5  # ImageScaleToTotalPixels at resolution_steps 1
    params = {"kind": "upscale", "unet": "seedvr2_7b_fp16.safetensors", "family": "seedvr2", "prompt": retouch["text"] if retouch else "",
              "negative": "", "width": round(w * s), "height": round(h * s), "steps": 1, "cfg": 1.0, "seed": seed, "loras": [],
              "megapixels": mp, "denoise": retouch["denoise"] if retouch else 0}
    return start(body, params, graphs.upscale(b64, mp, seed, retouch))


@router.post("/api/reframe")
async def reframe(request: Request):
    """A frame of a picture, cut out by the phone (graphs.reframe). `blank`, of the frame's size, is white where it is past the
    picture's edges, and `prompt` says what the picture shows; `change` is a model setup with a prompt and `denoise`."""
    body = await images.body(request)
    b64 = images.image(body)
    w, h = images.png_size(body)
    seed, text = inputs.seed(body.get("seed")), inputs.text(body, "prompt")
    if min(w, h) < 256 or max(w, h) > 3 * min(w, h):
        raise HTTPException(400, f"the frame is {w}×{h}: at least 256 pixels a side, and at most three times as long as wide")
    blank = str(body.get("blank") or "") or None
    if blank and images.png_size(body, "blank") != (w, h):
        raise HTTPException(400, "the blank part must be the frame's size")
    if blank and not text:
        raise HTTPException(400, "say what the picture shows, to draw past its edges")
    change = inputs.change(body.get("change"), seed)
    if not blank and not change and not graphs.small((w, h)):
        raise HTTPException(400, "nothing to do: the frame is as large as it would come back")
    width, height = graphs.framed(w, h)
    params = {"kind": "reframe", "unet": graphs.FILL["unet"] if blank else "seedvr2_7b_fp16.safetensors", "family": "reframe",
              "prompt": text, "negative": "", "width": width, "height": height, "steps": 8 if blank else 1, "cfg": 1.0, "seed": seed, "loras": []}
    if change:
        params.update(unet=change["unet"], prompt=change["text"], steps=change["steps"], cfg=change["cfg"])
    return start(body, params, graphs.reframe(b64, (w, h), seed, blank, text, change))


@router.post("/api/inpaint")
async def inpaint(request: Request):
    """Repaint part of an image (graphs.inpaint). The phone sends the image, its mask at the image's size (found
    with /api/mask and painted), the `prompt` for what goes inside, `dresser` (the Z-Image setup that draws it) and
    optionally `finish` (a setup that goes over it, with its strength as `denoise`), `target` (what the mask was found
    as, recorded only) and a face photo for the head swap, on the finish's Krea 2. Dressing is /api/people."""
    body = await images.body(request)
    b64, mask = str(body.get("image", "")), str(body.get("mask", ""))
    if not b64 or not mask or len(b64) > images.MAX_IMAGE or len(mask) > images.MAX_IMAGE:
        raise HTTPException(400, "missing image or mask, or larger than 40 MB")
    try:
        w, h = images.png_size(body)
        mw, mh = images.png_size(body, "mask")
        seed = inputs.seed(body.get("seed"))
    except (ValueError, TypeError) as e:
        raise HTTPException(400, f"malformed image, mask or number: {e}")
    if (mw, mh) != (w, h):
        raise HTTPException(400, f"the mask is {mw}×{mh} and the image {w}×{h}; they must match")
    text = inputs.text(body, "prompt")
    if not text:
        raise HTTPException(400, "say what goes inside the mask")
    target = inputs.text(body, "target")[:200]
    dresser = inputs.model_pass(body.get("dresser"), text, seed, "the repaint")
    if dresser["family"] != "zimage":
        raise HTTPException(400, "a repaint is drawn by a Z-Image model: its controlnet inpaints")
    finish = inputs.finish(body.get("finish"), text, seed)
    last = body["finish"] if finish else body["dresser"]
    # the job's model is what drew the last pixels; the head swap runs on it
    p = inputs.params({**last, "prompt": text, "seed": seed, "width": 1024, "height": 1024})
    reference = inputs.reference(body, p["family"])
    params = {**p, "kind": "inpaint", "width": w, "height": h, "target": target, "reference": bool(reference)}
    return start(body, params, graphs.inpaint(b64, mask, text, seed, dresser, finish, reference))


@router.post("/api/people")
async def edit_people(request: Request):
    """Everyone on a picture at once (graphs.people): each of `people` (their face's `box` in pixels as /api/faces found
    it, `text`, `loras`, and `outfit` over their `mask`, or `redraw`) dressed and their face redrawn. `dress` is hold,
    dresser and finish as /api/inpaint's; `face` the face pass's setup with its strength as `denoise`. A dressed person
    has a `mask` (the image's size, their area as the phone shows it) and optionally a `body` (their fitted body's depth
    from /api/body, the image's size), held to at `dress.hold`."""
    body = await images.body(request)
    b64 = images.image(body)
    try:
        w, h = images.png_size(body)
        seed = inputs.seed(body.get("seed"))
    except (ValueError, TypeError) as e:
        raise HTTPException(400, f"malformed image or number: {e}")
    raw = body.get("people")
    if not isinstance(raw, list) or not 1 <= len(raw) <= graphs.FACE_PEOPLE:
        raise HTTPException(400, f"send 1 to {graphs.FACE_PEOPLE} people")
    who = [inputs.who(x, w, h) for x in raw]
    dressing, redrawing = any(p["outfit"] for p in who), any(p["redraw"] for p in who)
    if not (dressing or redrawing):
        raise HTTPException(400, "nothing to do: dress someone or redraw a face")
    dress, last = None, None
    if dressing:
        d = body.get("dress")
        if not isinstance(d, dict) or d.get("hold") not in graphs.DRESS_HOLD:
            raise HTTPException(400, f"dressing needs dress.hold, one of {list(graphs.DRESS_HOLD)}")
        dresser = inputs.model_pass(d.get("dresser"), "dressing", seed, "the dress pass")
        if dresser["family"] != "zimage":
            raise HTTPException(400, "the dress pass runs on a Z-Image model: its controlnet holds the body")
        dress = {"hold": d["hold"], "dresser": dresser, "finish": inputs.finish(d.get("finish"), "dressing", seed)}
        last = d["finish"] if dress["finish"] else d["dresser"]
    face = None
    if redrawing:
        f = body.get("face")
        face = {**inputs.model_pass(f, "faces", seed, "the face pass"), "denoise": inputs.face_pass(f.get("denoise") if isinstance(f, dict) else None)}
        if face["denoise"] is None:
            raise HTTPException(400, "the face pass needs a strength")
        last = f
    # the job's model is what drew the last pixels: the face pass's when it runs, else the dressing's
    p = inputs.params({**last, "prompt": "; ".join(x["outfit"] or x["text"] for x in who)[:inputs.MAX_PROMPT] or "people", "seed": seed,
                       "width": 1024, "height": 1024})
    params = {**p, "kind": "people", "width": w, "height": h, "people": len(who)}
    return start(body, params, graphs.people(b64, who, seed, dress, face))
