"""What a request asks for, checked and put the way graphs takes it: a bad value is a 400 with a reason, never a 500."""
import json
import math
import random

from fastapi import HTTPException

from .. import graphs
from .images import MAX_IMAGE

MAX_PROMPT = 16000  # characters; it guards memory, and a prompt made from several people's descriptions is long
MAX_REFERENCE = 4 * 2**20  # base64 characters; the phone sends the photo at most 768 px a side
SIDES = ("", "left", "center", "right")


def text(body: dict, name: str) -> str:
    """A text field, trimmed; "" when it is not there."""
    value = "" if body.get(name) is None else body[name]
    if not isinstance(value, str):
        raise HTTPException(400, f"the {name} must be text")
    value = value.strip()
    if len(value) > MAX_PROMPT:
        raise HTTPException(400, f"the {name} is over {MAX_PROMPT} characters")
    return value


def model_file(unet: str) -> None:
    if not unet.endswith(graphs.MODEL_EXTENSIONS) or "/" in unet:
        raise HTTPException(400, f"not a model file: {unet!r}")


def params(body: dict) -> dict:
    unet = str(body.get("unet") or "")
    family = str(body.get("family") or "") or graphs.describe(unet)["family"]
    model_file(unet)
    if family not in graphs.FAMILIES:
        raise HTTPException(400, f"unknown model family {family!r}")
    d = graphs.VERIFIED.get(unet) if graphs.VERIFIED.get(unet, {}).get("family") == family else graphs.FAMILIES[family]
    prompt, negative = text(body, "prompt"), text(body, "negative")
    try:  # None means the default; 0 is a value, and gets the range error below
        width, height = int(body.get("width", 1024)), int(body.get("height", 1024))
        steps = d["steps"] if body.get("steps") is None else float(body["steps"])
        cfg = d["cfg"] if body.get("cfg") is None else float(body["cfg"])
    except (TypeError, ValueError) as e:
        raise HTTPException(400, f"malformed number: {e}")
    stack = loras(body.get("loras"))
    if not math.isfinite(steps) or steps != int(steps):
        raise HTTPException(400, "steps must be a whole number")
    steps = int(steps)
    if not prompt:
        raise HTTPException(400, "the prompt is empty")
    if not all(256 <= v <= 2048 and v % 16 == 0 for v in (width, height)):
        raise HTTPException(400, "width and height must be multiples of 16 between 256 and 2048")
    if not (1 <= steps <= 100 and 0 < cfg <= 20):
        raise HTTPException(400, "steps must be 1 to 100 and cfg above 0 and at most 20")
    return {"unet": unet, "family": family, "prompt": prompt, "negative": negative if cfg > 1 else "",
            "width": width, "height": height, "steps": steps, "cfg": cfg, "seed": seed(body.get("seed")),
            "loras": [{"name": n, "strength": w} for n, w in stack]}


def loras(raw) -> list[tuple[str, float]]:
    """A LoRA stack as graphs takes it, in its order: a render's, one person's or a clip's."""
    try:
        stack = [(str(x["name"]), float(x["strength"])) for x in raw or []]
    except (TypeError, ValueError, KeyError) as e:
        raise HTTPException(400, f"malformed LoRA: {e}")
    if any(not n or n.startswith(".") or "/" in n or "\\" in n for n, _ in stack):
        raise HTTPException(400, "a LoRA is a file name, without a folder")
    if len(stack) > 8 or any(not -8 <= w <= 8 for _, w in stack):
        raise HTTPException(400, "at most 8 LoRAs, strengths between -8 and 8")
    return stack


def seed(raw) -> int:
    """A seed as sent, or a new one; 2**53 stays exact in JavaScript, and ComfyUI takes up to 2**64."""
    if raw is None:
        return random.randrange(2**50)
    if isinstance(raw, bool) or not isinstance(raw, (int, float, str)):
        raise HTTPException(400, "the seed must be a whole number")
    try:
        value = int(raw)
    except (ValueError, OverflowError):  # json reads NaN and Infinity as numbers
        raise HTTPException(400, "the seed must be a whole number")
    if not 0 <= value < 2**53 or (isinstance(raw, float) and raw != value):
        raise HTTPException(400, "the seed must be a whole number from 0 to 2**53")
    return value


def photo(ref) -> str:
    if not isinstance(ref, str) or not ref or len(ref) > MAX_REFERENCE:
        raise HTTPException(400, "the face photo must be an image under 3 MB")
    return ref


def reference(body: dict, family: str) -> str | None:
    """The face photo a render or inpaint puts on its person (graphs._headswap), base64, or None."""
    ref = body.get("reference")
    if not ref:
        return None
    photo(ref)
    if family not in graphs.HEADSWAP_FAMILIES:
        raise HTTPException(400, f"face photos work with {', '.join(graphs.FAMILIES[f]['label'] for f in graphs.HEADSWAP_FAMILIES)} only")
    return ref


def pictures(body: dict, family: str) -> graphs.Pictures | None:
    """What a render takes the place and the person from (graphs.Pictures), or None."""
    shown = graphs.Pictures(body.get("place") or None, body.get("person") or None)
    if not any(shown):
        return None
    if any(len(p) > MAX_IMAGE for p in shown if p):
        raise HTTPException(400, "a picture must be under 40 MB")
    if family not in graphs.PICTURES_FAMILIES:
        raise HTTPException(400, f"pictures of a place or a person work with {', '.join(graphs.FAMILIES[f]['label'] for f in graphs.PICTURES_FAMILIES)} only")
    return shown


def reference_at(raw) -> dict | None:
    """Whose head the face photo goes on in a picture of several: `slot` of `sides` (where each stands), as the face pass
    tells them apart; None for one person, whose face is the largest."""
    if not raw:
        return None
    try:
        sides, slot = [str(s) for s in raw["sides"]], int(raw["slot"])
    except (TypeError, ValueError, KeyError) as e:
        raise HTTPException(400, f"malformed reference_at: {e}")
    if not 2 <= len(sides) <= graphs.FACE_PEOPLE or any(s not in SIDES for s in sides) or not 0 <= slot < len(sides):
        raise HTTPException(400, f"reference_at tells 2 to {graphs.FACE_PEOPLE} people apart by side, its slot among them")
    return {"slot": slot, "people": json.dumps(sides)}


def face_side(raw) -> dict | None:
    """Where the one person stands whose face is meant, in a picture with others in it, as StudioFaceMask takes it."""
    if not raw:
        return None
    if raw not in SIDES:
        raise HTTPException(400, "face_side is left, center or right")
    return {"side": raw}


def face_people(raw) -> list[dict] | None:
    """The people of a picture for the face pass, each with their description, own LoRAs, where they stand and maybe a
    face photo (graphs._facepasses); None for one person, whose face pass is the largest face with the whole prompt."""
    if not raw:
        return None
    if not isinstance(raw, list) or not 2 <= len(raw) <= graphs.FACE_PEOPLE:
        raise HTTPException(400, f"the face pass tells 2 to {graphs.FACE_PEOPLE} people apart")
    return [{**person(x), "face": x.get("face") and photo(x["face"])} for x in raw]


def person(x) -> dict:
    """One person of a picture as the face pass and People take them: their description, own LoRAs and side."""
    try:
        text, side = str(x.get("text", "")).strip(), str(x.get("side", ""))
        stack = loras(x.get("loras"))
    except (AttributeError, TypeError, ValueError) as e:
        raise HTTPException(400, f"malformed person: {e}")
    if len(text) > 2000 or side not in SIDES:
        raise HTTPException(400, "a person's description is up to 2000 characters, their side left, center or right")
    return {"text": text, "side": side, "loras": stack}


def face_pass(raw) -> float | None:
    """How strongly the face pass redraws the face (graphs._facepass), or None for no face pass."""
    if raw is None:
        return None
    lo, hi = graphs.FACE_PASS
    try:
        strength = float(raw)
    except (TypeError, ValueError):
        raise HTTPException(400, "malformed face pass strength")
    if not lo <= strength <= hi:
        raise HTTPException(400, f"face pass strength must be between {lo} and {hi}")
    return strength


def retouch(p: dict) -> dict:
    """A render's settings as graphs takes them for a second pass with its model."""
    return {"family": p["family"], "unet": p["unet"], "text": p["prompt"], "negative": p["negative"], "steps": p["steps"],
            "cfg": p["cfg"], "loras": [(x["name"], x["strength"]) for x in p["loras"]]}


def model_pass(spec, prompt: str, seed: int, what: str) -> dict:
    """One pass's model setup (unet, family, steps, cfg, loras) checked like a render's, as graphs takes it."""
    if not isinstance(spec, dict):
        raise HTTPException(400, f"{what} needs a model setup")
    return retouch(params({**spec, "prompt": prompt, "seed": seed, "width": 1024, "height": 1024}))


def _over(spec, prompt: str, seed: int, what: str, between: tuple[float, float]) -> dict | None:
    """A model setup that goes over a picture at `denoise`; None for none."""
    if spec is None:
        return None
    out = model_pass(spec, prompt, seed, f"the {what}")
    try:
        out["denoise"] = float(spec.get("denoise", 0.35))
    except (TypeError, ValueError, OverflowError) as e:
        raise HTTPException(400, f"malformed {what} strength: {e}")
    lo, hi = between
    if not lo <= out["denoise"] <= hi:
        raise HTTPException(400, f"{what} strength must be between {lo} and {hi}")
    return out


def finish(spec, prompt: str, seed: int) -> dict | None:
    """A light second pass with another setup (graphs.FINISH), after a render or a dressing."""
    return _over(spec, prompt, seed, "finish", graphs.FINISH)


def change(spec, seed: int) -> dict | None:
    """What a reframed picture is changed with, its own model and words (graphs.CHANGE)."""
    words = text(spec, "prompt") if isinstance(spec, dict) else ""
    return _over(spec, words, seed, "change", graphs.CHANGE)


def box(x, w: int, h: int) -> str | None:
    """A person's face box as the graphs take it ("x0,y0,x1,y1"), checked to lie inside the picture; None for none."""
    try:
        b = [int(v) for v in x["box"]] if isinstance(x, dict) and x.get("box") else None
    except (TypeError, ValueError) as e:
        raise HTTPException(400, f"malformed box: {e}")
    if b and (len(b) != 4 or not (0 <= b[0] < b[2] <= w and 0 <= b[1] < b[3] <= h)):
        raise HTTPException(400, "a face's box lies outside the picture")
    return ",".join(map(str, b)) if b else None


def part(x) -> str:
    p = str(x.get("part") or "").strip() if isinstance(x, dict) else ""
    if not 0 < len(p) <= 200:
        raise HTTPException(400, "say the part to find, in up to 200 characters")
    return p


def who(x, w: int, h: int) -> dict:
    """One person for /api/people, checked: their face's box inside the picture, what they wear over their own area as
    the phone shows it, the body they are held to if one was fitted, and whether their face is redrawn."""
    them, b = person(x), box(x, w, h)
    outfit = str(x.get("outfit") or "").strip()
    if not b and x.get("redraw"):
        raise HTTPException(400, "a face is redrawn by its box")
    mask, depth = (str(x.get(k) or "") or None for k in ("mask", "body"))
    for name, image in (("mask", mask), ("body", depth)):
        if image and tuple(x.get(f"{name}_size") or ()) != (w, h):
            raise HTTPException(400, f"a person's {name} must be the image's size")
    if len(outfit) > 2000:
        raise HTTPException(400, "an outfit is up to 2000 characters")
    if outfit and not mask:
        raise HTTPException(400, "a person is dressed over their area: find or paint it first")
    return {**them, "box": b, "outfit": outfit or None, "mask": mask, "body": depth if outfit else None,
            "redraw": bool(x.get("redraw"))}


def points(raw: dict, w: int, h: int) -> dict:
    """Tapped points as SAM takes them: up to 16 of each kind, whole pixels inside the image."""
    out = {}
    for kind in ("positive", "negative"):
        pts = [{"x": int(p["x"]), "y": int(p["y"])} for p in (raw.get(kind) or [])[:16]]
        if any(not (0 <= p["x"] < w and 0 <= p["y"] < h) for p in pts):
            raise ValueError("a point lies outside the image")
        out[kind] = pts
    return out
