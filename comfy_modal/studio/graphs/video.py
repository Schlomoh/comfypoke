"""A clip with sound, on MiniMax H3: from an image as its first frame, from words alone, or with what
reference images show. ComfyUI's own H3 graph
(workflow 11), with the clip sent back over the websocket and its first frame beside it as the picture the library shows."""
from typing import NamedTuple

from ..graph import G, Ref
from .parts import _image, _loras, _save, _unet

H3 = "minimax_h3_fl2va_pruned_int8_convrot.safetensors"
FAMILY = "h3"  # a LoRA family of its own; no image model, so not in FAMILIES
TURBO = ("minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors", 1.0)
# From references, H3 is another checkpoint with a turbo LoRA of its own.
REF = "minimax_h3_ref2va_pruned_int8_convrot.safetensors"
REF_TURBO = ("minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors", 1.0)
MAX_REFERENCES = 9  # images, as MiniMaxH3ReferenceToVideo takes them
QUALITY = {"fast": {"label": "Fast", "steps": 8, "turbo": True}, "best": {"label": "Best", "steps": 20, "turbo": False}}
# H3's makers show 29. A call (config.WORKER_CALL_TIMEOUT) also covers the clip ahead of it: by the times measured, two of
# the longest at 30 steps take about 55 minutes of its 60.
MAX_STEPS = 30
# What people run H3 and its turbo LoRAs with, the usual one first. H3 is distilled to run without CFG, so there is none to set.
SAMPLERS = ("res_multistep", "euler", "er_sde", "lcm")
SCHEDULERS = ("simple", "beta", "normal", "sgm_uniform")


class Run(NamedTuple):
    """How a clip is sampled. `turbo`: with the turbo LoRA, which a checkpoint that has one merged in does without."""
    unet: str = H3
    steps: int = QUALITY["fast"]["steps"]
    turbo: bool = True
    sampler: str = SAMPLERS[0]
    scheduler: str = SCHEDULERS[0]


FPS = 24
CRF = 17  # the encoder's own, 23, leaves 1.4 Mbit/s: grain and the texture of skin go
LENGTHS = {5: 124, 8: 192, 10: 243}  # seconds to frames: H3 makes 17k + 5 of them, and was trained on 124 to 362
SHORT, AREA, SIDE = 768, 768 * 1344, 32  # H3's native canvas, as its adapt_canvas in ComfyUI (nodes_minimax_h3.py)

# How a prompt says that its picture is the first frame, word for word as H3 was trained
# (docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md in MiniMaxAI/MiniMax-H3). The rest of the format is the app's (domain/recipe/script.ts).
FIRST_FRAME = "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced."
# The same for a clip that also ends on an image (3.2 there), at the clip's real length; the dash is the guide's.
BOTH_FRAMES = ("How the reference pictures align with the target video \u2014 Picture 1 (from Shot 1) aligns with the 0.00-second mark of the "
               "target video; Picture 2 (from Shot 1) aligns with the {end:.2f}-second mark of the target video.")


def both_frames(seconds: int) -> str:
    return BOTH_FRAMES.format(end=LENGTHS[seconds] / FPS)


def canvas(width: int, height: int) -> tuple[int, int]:
    """The size H3 draws this shape at: 768 on the short side, no more pixels than 1344x768, sides in 32s."""
    s = SHORT / min(width, height)
    s = min(s, (AREA / (width * height)) ** 0.5)
    return tuple(max(SIDE, round(v * s / SIDE) * SIDE) for v in (width, height))


def drawn_at(width: int, height: int) -> bool:
    """Whether a clip of this size can be H3's own, as its next part has to be."""
    return width % SIDE == 0 and height % SIDE == 0 and width * height <= AREA * 1.1  # canvas rounds a side up by half a SIDE


def animate(script: str, width: int, height: int, seconds: int, seed: int, loras: list[tuple[str, float]],
            image_b64: str | None = None, run: Run = Run(), references: list[str] = (), last_b64: str | None = None) -> dict:
    """`script` is the prompt after the first-frame line. `width` and `height` are the canvas. The image is cropped to it here: H3 itself would stretch it.
    `last_b64` is an image the clip ends on, beside the one it starts from.
    `references` are images instead, which the script calls <Picture 1> and on, and `run.unet` a checkpoint for them."""
    g = G()
    model, clip, vae = _loaded(g, run, loras, REF_TURBO if references else TURBO)
    scene = dict(clip=clip, vae=vae, prompt=script, width=width, height=height, length=LENGTHS[seconds], stage="encoding")
    if references:  # "match": each at the clip's own pixel count. "max" keeps up to 2048 px of it, at several times the time
        pictures = {f"ref_images.ref_image_{i}": _image(g, b64) for i, b64 in enumerate(references)}
        scene = g.add("MiniMaxH3ReferenceToVideo", pictures, ref_image_size="match", **scene)
    elif image_b64:
        fit = lambda b64: g.add("ImageScale", image=_image(g, b64), upscale_method="lanczos", width=width, height=height, crop="center")  # noqa: E731
        frames, line = {"first_frame": fit(image_b64)}, FIRST_FRAME
        if last_b64:
            frames, line = {**frames, "last_frame": fit(last_b64)}, both_frames(seconds)
        scene = g.add("MiniMaxH3ImageToVideo", **{**scene, **frames, "prompt": f"{line}\n\n{script}"})
    else:
        scene = g.add("MiniMaxH3ImageToVideo", **scene)
    frames, sound = _sampled(g, model, scene, scene.out(1), run, seed, vae, _sound_vae(g))
    return _sent(g, frames, sound)


def _loaded(g: G, run: Run, loras: list[tuple[str, float]], turbo: tuple[str, float]) -> tuple[Ref, Ref, Ref]:
    return (_loras(g, _unet(g, run.unet), [*loras, turbo] if run.turbo else loras),
            g.add("CLIPLoader", clip_name="qwen3vl_32b_minimax_h3_int8_convrot.safetensors", type="minimax", device="default", stage="loading"),
            g.add("VAELoader", vae_name="minimax_h3_video_vae_int8_convrot.safetensors", stage="loading"))


def _sound_vae(g: G) -> Ref:
    return g.add("VAELoader", vae_name="minimax_h3_audio_vae_fp32.safetensors")


def _sampled(g: G, model: Ref, scene: Ref, latent: list, run: Run, seed: int, vae: Ref, sound_vae: Ref) -> tuple[Ref, Ref]:
    """The frames and the sound."""
    sampled = g.add("SamplerCustomAdvanced", noise=g.add("RandomNoise", noise_seed=seed), guider=g.add("BasicGuider", model=model, conditioning=scene),
                    sampler=g.add("KSamplerSelect", sampler_name=run.sampler),
                    sigmas=g.add("BasicScheduler", model=model, scheduler=run.scheduler, steps=run.steps, denoise=1.0),
                    latent_image=latent, stage="sampling", role="sampler")
    return g.add("VAEDecode", samples=sampled, vae=vae, stage="decoding"), g.add("VAEDecodeAudio", samples=sampled, vae=sound_vae)


def _sent(g: G, frames: Ref, sound: Ref | list) -> dict:
    _save(g, g.add("ImageFromBatch", image=frames, batch_index=0, length=1))
    g.add("StudioVideoOutput", images=frames, audio=sound, fps=float(FPS), crf=CRF, stage="saving", role="clip")
    return g.prompt()


# A clip gone on from: H3 is given its last frames and their sound as a guide at the start of the next part, draws those again
# and carries on with the movement. A guide clip is 17k + 5 frames; the repeat is cut off, so a part adds that much less.
TAIL = 22
LONGEST = 30  # seconds in all: about 10 MB at CRF, and 9 GB of frames in the worker's memory
ADDS = {seconds: (frames - TAIL) / FPS for seconds, frames in LENGTHS.items()}


def extend(clip_b64: str, script: str, width: int, height: int, seconds: int, seed: int, loras: list[tuple[str, float]], run: Run = Run()) -> dict:
    """The clip with a part of `seconds` (ADDS says how much longer it gets) after it, as one. `width` and `height` are the clip's own.
    All of it is encoded again: at CRF three rounds of that cost 0.004 of SSIM, where joining the streams would depend on how
    the older part was encoded."""
    g = G()
    model, clip, vae = _loaded(g, run, loras, TURBO)
    before, sound_vae = g.add("StudioVideoBase64", data=clip_b64, stage="loading"), _sound_vae(g)
    scene = g.add("MiniMaxH3ImageToVideo", clip=clip, vae=vae, prompt=script, width=width, height=height, length=LENGTHS[seconds], stage="encoding")
    tail = g.add("StudioVideoTail", images=before, audio=before.out(1), frames=TAIL, fps=float(FPS))
    guided = g.add("MiniMaxH3AddGuide", positive=scene, vae=vae, audio_vae=sound_vae, latent=scene.out(1), image=tail, audio=tail.out(1), frame_idx=0, stage="encoding")
    frames, sound = _sampled(g, model, guided, scene.out(1), run, seed, vae, sound_vae)
    joined = g.add("StudioVideoJoin", images=before, audio=before.out(1), next_images=frames, next_audio=sound, overlap=TAIL, fps=float(FPS), stage="saving")
    return _sent(g, joined, joined.out(1))
