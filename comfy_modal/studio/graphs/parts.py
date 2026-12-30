"""What the studio's graphs are built from: a family's loaders, prompt and LoRAs, the sampler, SAM, and the two passes
that go over a person's head or face after a render (the head swap, the face pass)."""
import json
import os
from typing import NamedTuple

from ..graph import G, Ref
from .models import FAMILIES, LOADERS

FINISH = (0.1, 0.8)  # how much a finish may repaint, of a render or of dressed clothes; 0.35 keeps the shape and takes its look


def _unet(g: G, unet: str, stage: str = "loading") -> Ref:
    class_type, extra = LOADERS[os.path.splitext(unet)[1]]
    return g.add(class_type, unet_name=unet, **extra, stage=stage)


def _loras(g: G, model: Ref, loras: list[tuple[str, float]]) -> Ref:
    for name, strength in loras:
        model = g.add("LoraLoaderModelOnly", lora_name=name, strength_model=strength, model=model)
    return model


class Base(NamedTuple):
    bare: Ref  # the diffusion model as loaded, before LoRAs: what the head swap patches
    model: Ref  # with the LoRAs and the family's sampling shift: what samples
    clip: Ref
    vae: Ref
    positive: Ref
    negative: Ref


def _base(g: G, family: str, unet: str, text: str, negative: str, cfg: float, loras: list[tuple[str, float]]) -> Base:
    """Loaders, prompt and LoRA chain shared by a render, a retouch, a repaint and a finish."""
    f = FAMILIES[family]
    bare = _unet(g, unet)
    clip = g.add("CLIPLoader", clip_name=f["clip"][0], type=f["clip"][1], device="default", stage="loading")
    vae = g.add("VAELoader", vae_name=f["vae"], stage="loading")
    return _rebase(g, Base(bare, bare, clip, vae, bare, bare), family, text, negative, cfg, loras)


def _rebase(g: G, b: Base, family: str, text: str, negative: str, cfg: float, loras: list[tuple[str, float]]) -> Base:
    """The loaders of `b` (its bare model, encoder and VAE) with a prompt and LoRA chain of their own: what `_base`
    finishes, and one person's face pass."""
    pos = g.add("CLIPTextEncode", text=text, clip=b.clip, stage="encoding")
    neg = (g.add("CLIPTextEncode", text=negative, clip=b.clip) if cfg > 1
           else g.add("ConditioningZeroOut", conditioning=pos))
    model = _loras(g, b.bare, loras)
    if "shift" in FAMILIES[family]:
        model = g.add("ModelSamplingAuraFlow", shift=FAMILIES[family]["shift"], model=model)
    return Base(b.bare, model, b.clip, b.vae, pos, neg)


def _image(g: G, b64: str) -> Ref:
    return g.add("StudioImageBase64", data=b64, stage="loading")


def _save(g: G, image: Ref) -> None:
    g.add("SaveImageWebsocket", images=image, stage="decoding", role="output")


def _seedvr(g: G, resized: Ref, seed: int) -> Ref:
    """SeedVR2's detail on an image already scaled to the size it is to have, workflow 03's chain."""
    tiled = {"tile_size": 512, "overlap": 128, "temporal_size": 4096, "temporal_overlap": 8}
    model = g.add("UNETLoader", unet_name="seedvr2_7b_fp16.safetensors", weight_dtype="default", stage="upscaling")
    vae = g.add("VAELoader", vae_name="seedvr2_ema_vae_fp16.safetensors")
    encoded = g.add("VAEEncodeTiled", **tiled, pixels=g.add("SeedVR2Preprocess", resized_images=resized), vae=vae, stage="upscaling")
    cond = g.add("SeedVR2Conditioning", model=model, vae_conditioning=encoded)
    sampled = g.add("KSampler", seed=seed, steps=1, cfg=1.0, sampler_name="euler", scheduler="simple", denoise=1.0, model=model,
                    positive=cond, negative=cond.out(1), latent_image=encoded, stage="upscaling", role="upscaler")
    decoded = g.add("VAEDecodeTiled", **tiled, samples=sampled, vae=vae, stage="decoding")
    return g.add("SeedVR2PostProcessing", color_correction_method="lab", images=decoded, original_resized_images=resized)


def _sampler(g: G, family: str, b: Base, latent: Ref, seed: int, steps: int, cfg: float, denoise: float,
             stage: str = "sampling") -> Ref:
    return g.add("KSampler", seed=seed, steps=steps, cfg=cfg, sampler_name=FAMILIES[family]["sampler"], scheduler="simple",
                 denoise=denoise, model=b.model, positive=b.positive, negative=b.negative, latent_image=latent,
                 stage=stage, role="sampler")


# Workflow 09's crop: the source keeps its resolution, a box 3x the mask gives context, the box itself is worked on at
# 1024, and 32 px blend it back in. Holes stay holes: the phone's mask is meant as drawn. At 1.5x a small area filled
# most of the box, and a model given the whole picture's prompt drew the picture into it: a scene, a face, text on skin.
CROP = {"downscale_algorithm": "bilinear", "upscale_algorithm": "lanczos", "preresize": False, "preresize_mode": "ensure minimum resolution",
        "preresize_min_width": 1024, "preresize_min_height": 1024, "preresize_max_width": 16384, "preresize_max_height": 16384,
        "mask_fill_holes": False, "mask_expand_pixels": 0, "mask_invert": False, "mask_blend_pixels": 32, "mask_hipass_filter": 0.1,
        "extend_for_outpainting": False, "extend_up_factor": 1.0, "extend_down_factor": 1.0, "extend_left_factor": 1.0,
        "extend_right_factor": 1.0, "context_from_mask_extend_factor": 3.0, "output_resize_to_target_size": True,
        "output_target_width": 1024, "output_target_height": 1024, "output_padding": "32", "device_mode": "gpu (much faster)"}


def _sam(g: G, image: Ref, text: str, threshold: float, expand: int, points: dict | None = None) -> Ref:
    """What SAM 3.1 finds by `text`, by tapped `points` ({"positive": [{"x", "y"}], "negative": [...]}, in pixels)
    or by both, grown a little past its edge."""
    sam = g.add("CheckpointLoaderSimple", ckpt_name="sam3.1_multiplex_fp16.safetensors", stage="masking")
    more = {f"{k}_coords": json.dumps(v) for k, v in (points or {}).items() if v}
    if text:
        more["conditioning"] = g.add("CLIPTextEncode", text=text, clip=sam.out(1))
    found = g.add("SAM3_Detect", threshold=threshold, refine_iterations=2, individual_masks=False, model=sam, image=image,
                  stage="masking", **more)
    return g.add("GrowMask", expand=expand, tapered_corners=True, mask=found, stage="masking")



# A face photo is put on the person by a second pass: the BFS head swap LoRA (catalog.py) on the image's own
# Krea 2 model, the image and the photo as the two references of comfyui-krea2edit, as its maker's workflow
# does it. ref_boost 4.0 is that workflow's recommended fidelity: higher copies the photo harder.
# Only a box around the head is swapped, at 1024, and only the head is blended back: swapping the whole
# picture redrew all of it at 1 MP, softer than the render, and left a small head a few dozen pixels.
HEADSWAP_LORA = "bfs_head_swap_v1.1_krea2.safetensors"
HEADSWAP_PROMPT = "head_swap: replace the head with the reference head."
HEADSWAP_FAMILIES = ("krea2",)


def _head(g: G, image: Ref, which: dict) -> Ref:
    """One person's head as a mask: the face SCRFD finds for them (StudioFaceMask, as the face pass does), and SAM 3.1
    given a box around it and no words, which marks the head in it, hair included, keeping only what touches the face
    (StudioHeadMask). Asked for "head" by words, SAM picked one head of two, or part of a face under a hat, and the swap
    was pasted half in, or not at all. No face found: an empty mask, and nothing is swapped."""
    face = _face(g, image, **which)
    around = g.add("StudioFaceMask", image=image, grow=0.6, stage="masking", **which)
    sam = g.add("CheckpointLoaderSimple", ckpt_name="sam3.1_multiplex_fp16.safetensors", stage="masking")
    head = g.add("SAM3_Detect", threshold=0.4, refine_iterations=2, individual_masks=False, model=sam, image=image,
                 bboxes=around.out(1), stage="masking")
    return g.add("GrowMask", expand=16, tapered_corners=True, mask=g.add("StudioHeadMask", found=head, face=face, stage="masking"),
                 stage="masking")


def _headswap(g: G, b: Base, image: Ref, face_b64: str, seed: int, which: dict | None = None, ref_boost: float = 4.0) -> Ref:
    """The head swap on `image` with the Krea 2 loaders of `b`, on the largest face's person, or with `which`
    (StudioFaceMask's slot and people) one of several; returns the image with that head swapped and everything else
    untouched. The render's own LoRAs are left out on purpose: the swap LoRA was trained on the bare model."""
    # the box around the head is 2.5x, so shoulders and some scene come along as the swap LoRA expects
    crop = g.add("InpaintCropImproved", {**CROP, "context_from_mask_extend_factor": 2.5}, image=image,
                 mask=_head(g, image, which or {}), stage="masking")
    face = g.add("ImageScaleToTotalPixels", upscale_method="lanczos", megapixels=1.0, resolution_steps=16,
                 image=_image(g, face_b64))
    both = {"image": crop.out(1), "image_b": face}
    patched = g.add("Krea2EditModelPatch",
                    model=g.add("LoraLoaderModelOnly", lora_name=HEADSWAP_LORA, strength_model=1.0, model=b.bare),
                    source_latent=g.add("VAEEncode", pixels=crop.out(1), vae=b.vae),
                    source_latent_b=g.add("VAEEncode", pixels=face, vae=b.vae), ref_boost=ref_boost, ref_boost_a=1.0,
                    fit_mode="fit", vae=b.vae, source_image=crop.out(1), source_image_b=face, stage="swapping")
    swapped = g.add("KSampler", seed=seed, steps=10, cfg=1.0, sampler_name="euler", scheduler="simple", denoise=1.0, model=patched,
                    positive=g.add("Krea2EditGroundedEncode", clip=b.clip, prompt=HEADSWAP_PROMPT, grounding_px=512, system_prompt="", **both),
                    negative=g.add("Krea2EditGroundedEncode", clip=b.clip, prompt="", grounding_px=768, system_prompt="", **both),
                    latent_image=g.add("EmptySD3LatentImage", width=1024, height=1024, batch_size=1), stage="swapping", role="swapper")
    # only the head goes back in, blended over 32 px; the rest of the picture is the render's own pixels
    return g.add("InpaintStitchImproved", stitcher=crop,
                 inpainted_image=g.add("VAEDecode", samples=swapped, vae=b.vae, stage="decoding"), stage="decoding")


# Pictures a render takes the place and the person from: Krea 2 Identity Edit V2 (catalog.py), with the settings its maker gives for a
# person put into a scene. The place is held to the layout; the person stands beside it, so that they can be drawn anew in it.
PICTURES_LORA = "krea2_identity_edit_v2_r128.safetensors"
PICTURES_FAMILIES = ("krea2",)


class Pictures(NamedTuple):
    """Base64, one of them or both."""
    place: str | None = None
    person: str | None = None


def _pictured(g: G, b: Base, latent: Ref, text: str, negative: str, cfg: float, pictures: Pictures) -> Base:
    """`b` for a render of `latent` with what `pictures` show: the model patched with them and the prompt read together with
    them. Only for that render: a pass after it is of another size, and goes on with `b`."""
    shown = [_image(g, p) for p in pictures if p]
    sources, seen = {}, {}
    for end, image in zip(("", "_b"), shown):
        # the node fits the picture itself to the size drawn; the latent only has to be there, so a small one does
        small = g.add("ImageScaleToTotalPixels", upscale_method="lanczos", megapixels=0.25, resolution_steps=16, image=image)
        sources |= {f"source_image{end}": image, f"source_latent{end}": g.add("VAEEncode", pixels=small, vae=b.vae, stage="encoding")}
        seen |= {f"image{end}": image}
    # the nodes count from the last picture: ref_boost and ref_position are the person's, or the only picture's
    model = g.add("Krea2EditModelPatch", model=g.add("LoraLoaderModelOnly", lora_name=PICTURES_LORA, strength_model=1.0, model=b.model),
                  ref_boost=2.0 if pictures.person else 1.0, ref_boost_a=1.0, fit_mode="fit", vae=b.vae, target_latent=latent,
                  ref_position="beside (right of target)" if pictures.person else "aligned (trained)", ref_position_a="aligned (trained)", **sources)
    pos = g.add("Krea2EditGroundedEncode", clip=b.clip, prompt=text, grounding_px=768, system_prompt="", stage="encoding", **seen)
    neg = (g.add("Krea2EditGroundedEncode", clip=b.clip, prompt=negative, grounding_px=768, system_prompt="", **seen) if cfg > 1
           else g.add("ConditioningZeroOut", conditioning=pos))
    return b._replace(model=model, positive=pos, negative=neg)


# The face pass: a face a few dozen pixels high in a full-body render gets a few dozen pixels of the model's attention,
# which is where likeness goes first. A box twice the face is cut out, redrawn at 1024 by the last pass's model with its
# prompt and LoRAs (a character's LoRA included), lightly, and only the face is blended back. Skipped under a face
# photo: the head swap redraws the head at 1024 already.
FACE_PASS = (0.15, 0.6)


def _face(g: G, image: Ref, **which) -> Ref:
    """A face's box as a mask (comfy_nodes/studio_face StudioFaceMask): the largest, one person's of several (slot,
    people, refs) or a box the phone picked. SCRFD's, not SAM's "face", which can take the sky for one."""
    return g.add("StudioFaceMask", image=image, grow=0.15, stage="masking", **which)


def _facepass(g: G, b: Base, family: str, image: Ref, seed: int, steps: int, cfg: float, denoise: float, face: Ref) -> Ref:
    """The face under the mask `face` redrawn in `image`, and only it."""
    crop = g.add("InpaintCropImproved", {**CROP, "context_from_mask_extend_factor": 2.0}, image=image, mask=face)
    latent = g.add("SetLatentNoiseMask", samples=g.add("VAEEncode", pixels=crop.out(1), vae=b.vae), mask=crop.out(2))
    redrawn = g.add("VAEDecode", samples=_sampler(g, family, b, latent, seed, steps, cfg, denoise, "refining"), vae=b.vae,
                    stage="decoding")
    stitched = g.add("InpaintStitchImproved", stitcher=crop, inpainted_image=redrawn, stage="decoding")
    # only the face and its blend go back: with no face the mask is empty, and so is what changes
    keep = g.add("GrowMask", expand=CROP["mask_blend_pixels"], tapered_corners=True, mask=face)
    return g.add("ImageCompositeMasked", x=0, y=0, resize_source=False, destination=image, source=stitched, mask=keep)


FACE_PEOPLE = 4  # comfy_nodes/studio_face REFS: people a face pass tells apart


def _facepasses(g: G, b: Base, last: dict, image: Ref, seed: int, denoise: float, people: list[dict]) -> Ref:
    """One face pass per person of `people` (text, loras, side, face: a photo or None), each with only their own LoRAs
    and description, so two characters' faces do not drift towards each other. Which face is whose: assign.py."""
    refs = {f"ref_{n}": _image(g, p["face"]) for n, p in enumerate(people) if p.get("face")}
    sides = json.dumps([p["side"] for p in people])
    rendered = image
    for slot, p in enumerate(people):
        own = _rebase(g, b, last["family"], p["text"], last["negative"], last["cfg"], p["loras"])
        # every face is found in the render before any face pass, so each is decided on the same picture
        image = _facepass(g, own, last["family"], image, seed, last["steps"], last["cfg"], denoise,
                          _face(g, rendered, slot=slot, people=sides, **refs))
    return image
