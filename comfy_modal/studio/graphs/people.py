"""Dressing (workflow 08's chain) and People: everyone on a picture at once, their faces, areas, fitted bodies, and
each one dressed and their face redrawn."""
import json

from ..graph import G, Ref
from .models import FAMILIES
from .parts import CROP, Base, _base, _face, _facepass, _image, _loras, _rebase, _sam, _sampler, _save, _unet

# Dressing: workflow 08's chain. SAM 3D Body fits a body to the person, its depth render is cropped with the
# same box as the picture, and Z-Image's Fun Controlnet takes both the depth (the body stays put) and the
# picture around the mask (the new clothes agree with it), which is what lets it denoise fully in 8 steps.
# Optionally another model then goes over the same mask lightly, a plain masked img2img, so the fabric, skin and light
# are its own while the shape stays where Z-Image put it. The body is fitted on the phone's word only (graphs.body) and
# sent back as its depth: dressing never fits one by itself, and without one the controlnet gets the picture alone.
DRESS_HOLD = {"tight": 0.9, "loose": 0.65, "off": 0.9}  # controlnet strength; "off" gives it the picture but no body


def _people(g: G, image: Ref, most: int = 1) -> Ref:
    """The people RT-DETR finds, up to `most`, most likely first, as a BOUNDING_BOX."""
    detector = g.add("UNETLoader", unet_name="rt_detr_v4-x-hgnet_fp16.safetensors", weight_dtype="default", stage="fitting")
    return g.add("RTDETR_detect", threshold=0.5, class_name="person", max_detections=most, model=detector, image=image, stage="fitting")


def _body(g: G, image: Ref, person: Ref) -> Ref:
    """SAM 3D Body's mesh fitted to `person` (a BOUNDING_BOX of one); returns the fitted pose data."""
    model = g.add("SAM3DBody_Loader", model_file="sam_3d_body_dinov3_bf16.safetensors", stage="fitting")
    return g.add("SAM3DBody_Predict", run_hand_refinement=True, fov=0.0, batch_size=64, sam3d_body_model=model, image=image,
                 bboxes=person, stage="fitting")


def _mesh(shader: str, opacity: float = 1.0) -> dict:
    return {"width": 0, "height": 0, "render_style": "mesh", "render_style.shader": shader, "render_style.opacity": opacity,
            "render_style.person_palette_falloff": 0.6, "render_style.region": "full_body"}


def _dressed(g: G, image: Ref, mask: Ref, outfit: str, seed: int, hold: str, dresser: dict, finish: dict | None,
             depth: Ref | None = None) -> tuple[Ref, Base | None]:
    """`image` with what `mask` covers dressed in `outfit`, held to `depth` (the person's fitted body, the image's size)
    at `hold` when given. Returns the image and the finish's loaders, if any."""
    box = g.add("InpaintCropImproved", CROP, image=image, mask=mask, stage="masking")
    control = {}
    if depth is not None and hold != "off":
        control = {"image": g.add("InpaintCropImproved", CROP, image=depth, mask=mask, stage="fitting").out(1)}
    z = FAMILIES["zimage"]
    vae = g.add("VAELoader", vae_name=z["vae"], stage="dressing")
    clip = g.add("CLIPLoader", clip_name=z["clip"][0], type=z["clip"][1], device="default", stage="dressing")
    held = g.add("ZImageFunControlnet", strength=DRESS_HOLD[hold if control else "off"], model=_loras(g, _unet(g, dresser["unet"], "dressing"), dresser["loras"]),
                 model_patch=g.add("ModelPatchLoader", name="Z-Image-Turbo-Fun-Controlnet-Union-2.1-2602-8steps.safetensors", stage="dressing"),
                 vae=vae, inpaint_image=box.out(1), mask=box.out(2), **control, stage="dressing")
    pos = g.add("CLIPTextEncode", text=outfit, clip=clip, stage="encoding")
    latent = g.add("SetLatentNoiseMask", samples=g.add("VAEEncode", pixels=box.out(1), vae=vae), mask=box.out(2))
    sampled = g.add("KSampler", seed=seed, steps=dresser["steps"], cfg=dresser["cfg"], sampler_name=z["sampler"], scheduler="simple",
                    denoise=1.0, model=g.add("ModelSamplingAuraFlow", shift=z["shift"], model=held), positive=pos,
                    negative=g.add("ConditioningZeroOut", conditioning=pos), latent_image=latent, stage="dressing", role="dresser")
    dressed = g.add("VAEDecode", samples=sampled, vae=vae, stage="decoding")
    b = None
    if finish:
        b = _base(g, finish["family"], finish["unet"], finish["text"], finish["negative"], finish["cfg"], finish["loras"])
        latent = g.add("SetLatentNoiseMask", samples=g.add("VAEEncode", pixels=dressed, vae=b.vae, stage="encoding"), mask=box.out(2))
        sampled = _sampler(g, finish["family"], b, latent, seed, finish["steps"], finish["cfg"], finish["denoise"], "refining")
        dressed = g.add("VAEDecode", samples=sampled, vae=b.vae, stage="decoding")
    return g.add("InpaintStitchImproved", stitcher=box, inpainted_image=dressed, stage="decoding"), b


def faces(image_b64: str, people: list[dict]) -> dict:
    """Every face on the picture and whose it is: `people` (side, face: a photo or None) as StudioFaceMask takes them."""
    g = G()
    image = _image(g, image_b64)
    refs = {f"ref_{n}": _image(g, p["face"]) for n, p in enumerate(people) if p.get("face")}
    labels = g.add("StudioFaceLabels", image=image, grow=0.15, people=json.dumps([p["side"] for p in people]), stage="finding",
                   **refs)
    _save(g, labels)
    return g.prompt()


class _Finder:
    """What finding people's areas in one picture shares: RT-DETR's people, the SAM model, and one find per part."""

    def __init__(self, g: G, source: Ref):
        self.g, self.source = g, source
        self.found = _people(g, source, most=8)
        self.sam: Ref | None = None  # loaded with the first area found here: one drawn on the phone needs none
        self.clothes: dict[str, Ref] = {}

    def person(self, box: str | None) -> Ref:
        """The person whose face is at `box`, or without one the likeliest, as a BOUNDING_BOX of one."""
        return self.g.add("StudioPersonBox", image=self.source, people=self.found, box=box or "", stage="masking")

    def area(self, person: Ref, part: str) -> Ref:
        """What `part` names on `person`. SAM with a box and no words is the person in it; with words it would take the
        box for an example of what to find and mark everyone's clothes, so the clothes found by words are cut to them."""
        g = self.g
        self.sam = self.sam or g.add("CheckpointLoaderSimple", ckpt_name="sam3.1_multiplex_fp16.safetensors", stage="masking")
        alone = g.add("SAM3_Detect", threshold=0.4, refine_iterations=2, individual_masks=False, model=self.sam, image=self.source,
                      bboxes=person, stage="masking")
        if part not in self.clothes:
            self.clothes[part] = _sam(g, self.source, part, 0.4, 12)
        return g.add("MaskComposite", x=0, y=0, operation="multiply", destination=self.clothes[part],
                     source=g.add("GrowMask", expand=12, tapered_corners=True, mask=alone), stage="masking")


def areas(image_b64: str, who: list[dict]) -> dict:
    """Each of `who`'s (box, part) area as People would find it, side by side in one image (StudioMaskStrip)."""
    g = G()
    find = _Finder(g, _image(g, image_b64))
    masks = {f"mask_{n}": find.area(find.person(p["box"]), p["part"]) for n, p in enumerate(who)}
    _save(g, g.add("StudioMaskStrip", stage="masking", **masks))
    return g.prompt()


def body(image_b64: str, box: str | None = None) -> dict:
    """One person's fitted body as depth, the image's size: the person whose face is at `box` (or without one whoever
    RT-DETR likes best). The phone shows it, and sends it back with a dressing to hold to."""
    g = G()
    image = _image(g, image_b64)
    person = g.add("StudioPersonBox", image=image, people=_people(g, image, most=8), box=box or "", stage="fitting")
    _save(g, g.add("SAM3DBody_Render", _mesh("depth"), pose_data=_body(g, image, person), stage="fitting"))
    return g.prompt()


def people(image_b64: str, who: list[dict], seed: int, dress_with: dict | None, face_with: dict | None) -> dict:
    """Each of `who` (box: their face's "x0,y0,x1,y1", or None when no face was found; text, loras; `outfit` over their
    own `mask` as the phone shows it, held to their fitted `body` when one is sent; `redraw` for their face) dressed and
    redrawn. `dress_with` is hold, dresser and finish as in `_dressed` (the finish's text is each person's outfit);
    `face_with` is the face pass's setup (family, unet, negative, steps, cfg) and strength (denoise), each face with its
    person's own text and LoRAs on loaders they share."""
    g = G()
    source = image = _image(g, image_b64)
    for p in (x for x in who if x.get("outfit")):
        area = g.add("ImageToMask", channel="red", image=_image(g, p["mask"]))
        depth = _image(g, p["body"]) if p.get("body") else None
        d = dress_with
        finish = d["finish"] and {**d["finish"], "text": p["outfit"]}
        image, _ = _dressed(g, image, area, p["outfit"], seed, d["hold"], d["dresser"], finish, depth)
    f, b = face_with, None
    for p in (x for x in who if x.get("redraw") and x["box"]):
        b = (_rebase(g, b, f["family"], p["text"], f["negative"], f["cfg"], p["loras"]) if b
             else _base(g, f["family"], f["unet"], p["text"], f["negative"], f["cfg"], p["loras"]))
        image = _facepass(g, b, f["family"], image, seed, f["steps"], f["cfg"], f["denoise"], _face(g, source, box=p["box"]))
    _save(g, image)
    return g.prompt()
