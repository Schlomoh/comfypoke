"""A clip that leaves over the websocket, for the studio's videos; and one that comes back, to be sharpened or gone on from.

SaveVideo writes to the output folder, which is the io volume, and the studio keeps its runs off that volume (see
Worker.run). This node encodes the clip in memory and sends it as SaveImageWebsocket sends an image: one binary frame,
event 1 (ComfyUI's image event), with a format of its own after its 1 for JPEG and 2 for PNG.
"""
import base64
import io
import struct
import time
from fractions import Fraction

from comfy_api.latest import InputImpl, Types
from server import PromptServer

IMAGE_EVENT = 1  # protocol.BinaryEventTypes.PREVIEW_IMAGE
MP4 = 3


class StudioVideoOutput:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"images": ("IMAGE",), "fps": ("FLOAT", {"default": 24.0, "min": 1.0, "max": 120.0, "step": 1.0})},
                "optional": {"audio": ("AUDIO",), "crf": ("INT", {"default": -1, "min": -1, "max": 51})}}  # -1: the encoder's own

    RETURN_TYPES = ()
    FUNCTION = "send"
    OUTPUT_NODE = True
    CATEGORY = "video"

    @classmethod
    def IS_CHANGED(cls, **_):
        return time.time()  # the same prompt again must send its clip again, not count as already done

    def send(self, images, fps: float, audio=None, crf: int = -1):
        mp4 = io.BytesIO()
        clip = InputImpl.VideoFromComponents(Types.VideoComponents(images=images, audio=audio, frame_rate=Fraction(fps)))
        clip.save_to(mp4, format=Types.VideoContainer.MP4, codec=Types.VideoCodec.H264, **({} if crf < 0 else {"crf": crf}))  # no metadata: it would hold the prompt
        server = PromptServer.instance
        server.send_sync(IMAGE_EVENT, struct.pack(">I", MP4) + mp4.getvalue(), server.client_id)
        return {}


class StudioVideoBase64:
    """An MP4 that arrives inside the prompt, as studio_image's picture does: its frames and its sound, None without."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"data": ("STRING", {"multiline": False})}}

    RETURN_TYPES = ("IMAGE", "AUDIO")
    FUNCTION = "load"
    CATEGORY = "video"

    def load(self, data: str):
        clip = InputImpl.VideoFromFile(io.BytesIO(base64.b64decode(data))).get_components()
        return (clip.images[..., :3].float(), clip.audio)


AUDIO_LATENT = 1 / 40  # seconds: H3's audio VAE fills the last one up with silence, which would then be guided to
FADE = 0.02  # seconds over which one sound becomes the other: a hard cut can click


def _sound(audio, start: float, seconds: float):
    """A stretch of a sound in samples, silence where it has ended."""
    import torch

    rate, first = audio["sample_rate"], round(start * audio["sample_rate"])
    out = audio["waveform"][..., first:first + round(seconds * rate)]
    return torch.nn.functional.pad(out, (0, round(seconds * rate) - out.shape[-1]))


BLEND = 4  # frames both have over which the clip's own become the drawn ones: they are a little apart in place
EASE = 24  # frames after those over which the colors go from the clip's to the drawn ones


def _seam(kept, drawn):
    """The frames where a clip meets a part drawn on from it, going away from the clip: `kept` its last BLEND frames, `drawn` the
    same ones drawn again and the EASE after them. H3 draws what it was guided by brighter by a varying amount, and the first
    frame or two past it too, which flashes at a cut."""
    import torch

    def colored(x, like, much):
        mean, spread = x.mean(dim=(1, 2), keepdim=True), x.std(dim=(1, 2), keepdim=True)
        to = (x - mean) / spread.clip(min=1e-4) * like.std(dim=(1, 2), keepdim=True) + like.mean(dim=(1, 2), keepdim=True)
        return x + much * (to - x)

    drawn = drawn.to(kept)
    rise = (torch.arange(BLEND).to(kept) + 1).reshape(-1, 1, 1, 1) / (BLEND + 1)
    blended = kept * (1 - rise) + colored(drawn[:BLEND], kept, 1) * rise
    after = drawn[BLEND:]
    fall = 1 - torch.arange(len(after)).to(kept).reshape(-1, 1, 1, 1) / EASE
    return torch.cat([blended, colored(after, kept[-1:], fall)]).clip(0, 1)


class StudioVideoEdge:
    """The first or last `frames` of a clip with their sound: what a part begins or ends on (MiniMaxH3AddGuide)."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"images": ("IMAGE",), "audio": ("AUDIO",), "end": ("BOOLEAN", {"default": True}),
                             "frames": ("INT", {"default": 22, "min": 1, "max": 3600}), "fps": ("FLOAT", {"default": 24.0, "min": 1.0, "max": 120.0})}}

    RETURN_TYPES = ("IMAGE", "AUDIO")
    FUNCTION = "cut"
    CATEGORY = "video"

    def cut(self, images, audio, end: bool, frames: int, fps: float):
        if len(images) < frames:
            raise ValueError(f"a clip of {len(images)} frames is too short to go on from")
        first = len(images) - frames if end else 0
        seconds = int(frames / fps / AUDIO_LATENT) * AUDIO_LATENT
        return (images[first:first + frames], {"waveform": _sound(audio, first / fps, seconds), "sample_rate": audio["sample_rate"]})


class StudioVideoJoin:
    """Two stretches of video as one, where the last `overlap` frames of the first are the first ones of the second again:
    they are kept from the first, or from the second with `keep_next`, and eased into the other (_seam)."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"images": ("IMAGE",), "audio": ("AUDIO",), "next_images": ("IMAGE",), "next_audio": ("AUDIO",),
                             "keep_next": ("BOOLEAN", {"default": False}), "overlap": ("INT", {"default": 22, "min": 1, "max": 3600}),
                             "fps": ("FLOAT", {"default": 24.0, "min": 1.0, "max": 120.0})}}

    RETURN_TYPES = ("IMAGE", "AUDIO")
    FUNCTION = "join"
    CATEGORY = "video"

    def join(self, images, audio, next_images, next_audio, keep_next: bool, overlap: int, fps: float):
        import torch

        if images.shape[1:] != next_images.shape[1:]:
            raise ValueError("the two clips are not the same size")
        kept, skipped = (len(images) - overlap, 0) if keep_next else (len(images), overlap)
        # both sounds are there all through the overlap: the one becomes the other inside it, next to the seam
        early = 0 if keep_next else FADE
        old = _sound(audio, 0, kept / fps + FADE - early)
        new = _sound(next_audio, skipped / fps - early, (len(next_images) - skipped) / fps + early).to(old)
        fade = round(FADE * audio["sample_rate"])
        rise = torch.linspace(0, 1, fade).to(old)
        mixed = old[..., -fade:] * (1 - rise) + new[..., :fade] * rise
        sound = torch.cat([old[..., :-fade], mixed, new[..., fade:]], dim=-1)
        if keep_next:  # the same, seen from the clip backwards in time
            ease = min(EASE, kept)
            seam = _seam(next_images[:BLEND].flip(0), images[kept - ease:kept + BLEND].flip(0)).flip(0)
            parts = [images[:kept - ease], seam, next_images[BLEND:]]
        else:
            seam = _seam(images[-BLEND:], next_images[overlap - BLEND:overlap + EASE])
            parts = [images[:-BLEND], seam, next_images[overlap + EASE:]]
        return (torch.cat([p.to(images) for p in parts]), {"waveform": sound, "sample_rate": audio["sample_rate"]})


class BlackPicture(RuntimeError):
    """The upscaler gave black for a clip that is not: it does on some drivers, without an error."""


_effect: dict[tuple, object] = {}  # the one loaded effect: a new one for every run leaks host memory


class StudioVideoSharpen:
    """RTX Video Super Resolution to `width` by `height`, frame by frame. The library is NVIDIA's and needs the GPU and
    libnvidia-ngx (comfy_modal/image.py): it is imported when it runs, as the GUI's container has neither."""

    @classmethod
    def INPUT_TYPES(cls):
        side = ("INT", {"default": 1080, "min": 64, "max": 4096, "step": 2})
        return {"required": {"images": ("IMAGE",), "width": side, "height": side}}

    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "sharpen"
    CATEGORY = "video"

    def sharpen(self, images, width: int, height: int):
        import comfy.model_management as mm
        import comfy.utils
        import nvvfx
        import torch

        mm.free_memory(4 * 2**30, mm.get_torch_device())  # ComfyUI keeps models there and does not know of this one
        if (width, height) not in _effect:
            _effect.clear()
            effect = nvvfx.VideoSuperRes(quality=nvvfx.QualityLevel["HIGHBITRATE_ULTRA"])
            effect.output_width, effect.output_height = width, height
            effect.load()
            _effect[width, height] = effect
        out, bar = torch.empty((len(images), height, width, 3)), comfy.utils.ProgressBar(len(images))
        for i, frame in enumerate(images):
            sharp = _effect[width, height].run(frame.cuda().movedim(-1, 0).contiguous())
            out[i] = torch.from_dlpack(sharp.image).clone().movedim(0, -1).cpu()  # its buffer is the next frame's too
            bar.update(1)
        out.clamp_(0, 1)
        if images.mean() > 0.02 and out.mean() < 0.1 * images.mean():
            raise BlackPicture("the sharpened clip is black")
        return (out,)


NODE_CLASS_MAPPINGS = {"StudioVideoOutput": StudioVideoOutput, "StudioVideoBase64": StudioVideoBase64, "StudioVideoSharpen": StudioVideoSharpen,
                       "StudioVideoEdge": StudioVideoEdge, "StudioVideoJoin": StudioVideoJoin}
NODE_DISPLAY_NAME_MAPPINGS = {"StudioVideoOutput": "Send Video (Websocket)", "StudioVideoSharpen": "RTX Sharpen (Studio)"}
