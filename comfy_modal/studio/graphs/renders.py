"""A render, an upscale and a repaint, and the two looks at a picture that are one node each: what SAM finds, how
alike two faces are."""
from ..graph import G
from .models import FAMILIES
from .parts import _base, _face, _facepass, _facepasses, _headswap, _image, _sam, _sampler, _save
from .people import _dressed

def graph(family: str, unet: str, text: str, negative: str, width: int, height: int, seed: int, steps: int, cfg: float,
          loras: list[tuple[str, float]], face: str | None = None, finish: dict | None = None,
          face_pass: float | None = None, face_people: list[dict] | None = None, face_at: dict | None = None) -> dict:
    """A render. With `finish` (family, unet, text, negative, steps, cfg, loras, denoise) another model goes over the
    whole image lightly afterwards; with `face` (a base64 photo) the head swap runs last, on the last pass's model, on the
    largest face or with `face_at` (slot and people, as StudioFaceMask takes them) one person's of several, or with its `side`
    that of the one person among others; without one `face_pass` (a strength) redraws the face with it: each person's of
    `face_people` with their own, or the same one face."""
    g = G()
    b = _base(g, family, unet, text, negative, cfg, loras)
    latent = g.add(FAMILIES[family]["latent"], width=width, height=height, batch_size=1)
    out = g.add("VAEDecode", samples=_sampler(g, family, b, latent, seed, steps, cfg, 1.0), vae=b.vae, stage="decoding")
    if finish:
        f = finish
        b = _base(g, f["family"], f["unet"], f["text"], f["negative"], f["cfg"], f["loras"])
        latent = g.add("VAEEncode", pixels=out, vae=b.vae, stage="encoding")
        out = g.add("VAEDecode", samples=_sampler(g, f["family"], b, latent, seed, f["steps"], f["cfg"], f["denoise"]), vae=b.vae,
                    stage="decoding")
    if face:
        out = _headswap(g, b, out, face, seed, face_at)
    elif face_pass:
        last = finish or {"family": family, "steps": steps, "cfg": cfg, "negative": negative}
        out = (_facepasses(g, b, last, out, seed, face_pass, face_people) if face_people
               else _facepass(g, b, last["family"], out, seed, last["steps"], last["cfg"], face_pass,
                              _face(g, out, **(face_at or {}))))
    _save(g, out)
    return g.prompt()


def upscale(image_b64: str, megapixels: float, seed: int, retouch: dict | None = None) -> dict:
    """SeedVR2 to `megapixels`, workflow 03's chain. With `retouch` (family, unet, text, negative, steps,
    cfg, loras, denoise) a light img2img pass with the image's own model runs first, at its own size:
    the prompt steers the touch-up cheaply, and SeedVR2 then restores detail on the result."""
    g = G()
    source = _image(g, image_b64)
    if retouch:
        r = retouch
        b = _base(g, r["family"], r["unet"], r["text"], r["negative"], r["cfg"], r["loras"])
        latent = g.add("VAEEncode", pixels=source, vae=b.vae, stage="encoding")
        source = g.add("VAEDecode", samples=_sampler(g, r["family"], b, latent, seed, r["steps"], r["cfg"], r["denoise"]),
                       vae=b.vae, stage="decoding")
    tiled = {"tile_size": 512, "overlap": 128, "temporal_size": 4096, "temporal_overlap": 8}
    model = g.add("UNETLoader", unet_name="seedvr2_7b_fp16.safetensors", weight_dtype="default", stage="upscaling")
    vae = g.add("VAELoader", vae_name="seedvr2_ema_vae_fp16.safetensors")
    resized = g.add("ImageScaleToTotalPixels", upscale_method="lanczos", megapixels=megapixels, resolution_steps=1, image=source)
    encoded = g.add("VAEEncodeTiled", **tiled, pixels=g.add("SeedVR2Preprocess", resized_images=resized), vae=vae, stage="upscaling")
    cond = g.add("SeedVR2Conditioning", model=model, vae_conditioning=encoded)
    sampled = g.add("KSampler", seed=seed, steps=1, cfg=1.0, sampler_name="euler", scheduler="simple", denoise=1.0, model=model,
                    positive=cond, negative=cond.out(1), latent_image=encoded, stage="upscaling", role="upscaler")
    decoded = g.add("VAEDecodeTiled", **tiled, samples=sampled, vae=vae, stage="decoding")
    _save(g, g.add("SeedVR2PostProcessing", color_correction_method="lab", images=decoded, original_resized_images=resized))
    return g.prompt()


def inpaint(image_b64: str, mask_b64: str, text: str, seed: int, dresser: dict, finish: dict | None,
            face: str | None = None) -> dict:
    """Repaint what the mask covers with `text`: dressing's chain with no body, Z-Image's inpainting controlnet drawing
    it and `finish` (family, unet, negative, steps, cfg, loras, denoise) going over it lightly; with `face`, the head
    swap runs on the result with the finish's Krea 2. Krea 2 has no inpainting model: through LanPaint at full strength
    it drew objects into plain skin."""
    g = G()
    image = _image(g, image_b64)
    mask = g.add("ImageToMask", channel="red", image=_image(g, mask_b64))  # white on black, the image's size, as drawn
    out, b = _dressed(g, image, mask, text, seed, "off", dresser, finish and {**finish, "text": text})
    _save(g, _headswap(g, b, out, face, seed) if face and b else out)
    return g.prompt()


def mask(image_b64: str, text: str = "", points: dict | None = None) -> dict:
    """What SAM 3.1 finds in the image by `text` or tapped `points`, as white on black: the phone adds it to the mask
    it paints."""
    g = G()
    _save(g, g.add("MaskToImage", mask=_sam(g, _image(g, image_b64), text, 0.4, 12, points)))
    return g.prompt()


def face(image_b64: str, reference_b64: str) -> dict:
    """How much the largest face in the image looks like the one in the reference photo (comfy_nodes/studio_face): a
    score, and no image."""
    g = G()
    g.add("StudioFaceScore", image=_image(g, image_b64), reference=_image(g, reference_b64), stage="comparing")
    return g.prompt()
