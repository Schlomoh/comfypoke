"""A picture framed anew: the phone cuts the frame out and sends only that, black where it reaches past the picture. What is
black is drawn, what is too small is sharpened, and with a change the picture's own model goes over it.

Looked at on 2026-12-29 with two pictures. SeedVR2 made a half and a third of one sharp and left the people who they were; Krea 2
over it, already at 0.2, gave them freckles and other faces, so nothing goes over a frame unless a change is asked for. Past
the edges the inpaint-edit LoRA carried the place on as well as Z-Image's controlnet or better, and with the picture's own
pixels put back there was no seam. A new angle from MoGe's mesh tore the face at 20 degrees already."""
from ..graph import G, Ref
from .parts import _base, _image, _sampler, _save, _seedvr
from .models import FAMILIES

FILL = {"unet": "krea2_turbo_bf16.safetensors", "lora": "krea2_inpaint_edit_v2_17500.safetensors"}
CHANGE = (0.2, 0.8)  # how much a change may repaint
AREA = 1024 * 1024  # the edit nodes take a reference of up to a megapixel
SOFT = 0.9  # a frame with fewer than this part of the pixels it is drawn at is sharpened


def framed(w: int, h: int) -> tuple[int, int]:
    """The size a frame comes back at: about a megapixel in its shape, in 16s."""
    s = (AREA / (w * h)) ** 0.5
    return max(256, round(w * s / 16) * 16), max(256, round(h * s / 16) * 16)


def small(cut: tuple[int, int]) -> bool:
    """Whether a frame has too few pixels for the size it comes back at, and is sharpened."""
    w, h = framed(*cut)
    return cut[0] * cut[1] < SOFT * w * h


def _filled(g: G, image: Ref, blank: Ref, text: str, seed: int, size: tuple[int, int]) -> Ref:
    """What is blank drawn by Krea 2's inpaint-edit LoRA, as its maker's workflow does it (the picture as the one reference,
    black where to draw), and the picture's own pixels back over a soft edge."""
    clip, kind = FAMILIES["krea2"]["clip"]
    encoder = g.add("CLIPLoader", clip_name=clip, type=kind, device="default", stage="loading")
    vae = g.add("VAELoader", vae_name=FAMILIES["krea2"]["vae"], stage="loading")
    lora = g.add("LoraLoaderModelOnly", lora_name=FILL["lora"], strength_model=1.0,
                 model=g.add("UNETLoader", unet_name=FILL["unet"], weight_dtype="default", stage="loading"))
    positive = g.add("TextEncodeKrea2OstrisEdit", clip=encoder, vae=vae, image1=image, prompt=text, stage="encoding")
    drawn = g.add("KSampler", seed=seed, steps=8, cfg=1.0, sampler_name="euler_ancestral", scheduler="simple", denoise=1.0,
                  model=g.add("Krea2OstrisEditModelPatch", model=lora, kv_cache=True),  # off by default, and needed for a mask
                  positive=positive, negative=g.add("ConditioningZeroOut", conditioning=positive),
                  latent_image=g.add("EmptyLatentImage", width=size[0], height=size[1], batch_size=1), stage="sampling", role="sampler")
    edge = g.add("ImageBlur", blur_radius=24, sigma=10.0,
                 image=g.add("MaskToImage", mask=g.add("GrowMask", expand=24, tapered_corners=True, mask=blank)))
    return g.add("ImageCompositeMasked", x=0, y=0, resize_source=False, destination=image,
                 source=g.add("VAEDecode", samples=drawn, vae=vae, stage="decoding"), mask=g.add("ImageToMask", channel="red", image=edge))


def reframe(image_b64: str, cut: tuple[int, int], seed: int, blank_b64: str | None = None, text: str = "",
            change: dict | None = None) -> dict:
    """The frame `cut` (its size) out of a picture at about a megapixel. `blank_b64` is white where it is past the edges, drawn
    from `text`; `change` (family, unet, text, negative, steps, cfg, loras, denoise) goes over all of it last."""
    g = G()
    w, h = size = framed(*cut)
    fit = lambda b64: g.add("ImageScale", image=_image(g, b64), upscale_method="lanczos", width=w, height=h, crop="disabled", role="frame")  # noqa: E731
    out = fit(image_b64)
    if blank_b64:
        out = _filled(g, out, g.add("ImageToMask", channel="red", image=fit(blank_b64)), text, seed, size)
    if small(cut):
        out = _seedvr(g, out, seed)
    if change:
        c = change
        b = _base(g, c["family"], c["unet"], c["text"], c["negative"], c["cfg"], c["loras"])
        latent = g.add("VAEEncode", pixels=out, vae=b.vae, stage="encoding")
        out = g.add("VAEDecode", samples=_sampler(g, c["family"], b, latent, seed, c["steps"], c["cfg"], c["denoise"]), vae=b.vae,
                    stage="decoding")
    _save(g, out)
    return g.prompt()
