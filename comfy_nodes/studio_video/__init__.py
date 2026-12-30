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


def _sound(audio, start: float, seconds: float):
    """A stretch of a sound in samples, silence where it has ended."""
    import torch

    rate, first = audio["sample_rate"], round(start * audio["sample_rate"])
    out = audio["waveform"][..., first:first + round(seconds * rate)]
    return torch.nn.functional.pad(out, (0, round(seconds * rate) - out.shape[-1]))


class StudioVideoTail:
    """The last `frames` of a clip with their sound: what the next part starts on (MiniMaxH3AddGuide)."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"images": ("IMAGE",), "audio": ("AUDIO",), "frames": ("INT", {"default": 22, "min": 1, "max": 3600}),
                             "fps": ("FLOAT", {"default": 24.0, "min": 1.0, "max": 120.0})}}

    RETURN_TYPES = ("IMAGE", "AUDIO")
    FUNCTION = "cut"
    CATEGORY = "video"

    def cut(self, images, audio, frames: int, fps: float):
        if len(images) < frames:
            raise ValueError(f"a clip of {len(images)} frames is too short to go on from")
        sound = _sound(audio, (len(images) - frames) / fps, frames / fps)
        return (images[-frames:], {"waveform": sound, "sample_rate": audio["sample_rate"]})


FADE = 0.02  # seconds over which the old sound becomes the new one: a hard cut can click


class StudioVideoJoin:
    """A clip and the part that goes on from it, whose first `overlap` frames are the clip's last ones again."""

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"images": ("IMAGE",), "audio": ("AUDIO",), "next_images": ("IMAGE",), "next_audio": ("AUDIO",),
                             "overlap": ("INT", {"default": 22, "min": 1, "max": 3600}), "fps": ("FLOAT", {"default": 24.0, "min": 1.0, "max": 120.0})}}

    RETURN_TYPES = ("IMAGE", "AUDIO")
    FUNCTION = "join"
    CATEGORY = "video"

    def join(self, images, audio, next_images, next_audio, overlap: int, fps: float):
        import torch

        rate, seam = audio["sample_rate"], overlap / fps
        old = _sound(audio, 0, len(images) / fps)
        new = _sound(next_audio, seam - FADE, (len(next_images) - overlap) / fps + FADE).to(old)
        fade = round(FADE * rate)
        rise = torch.linspace(0, 1, fade).to(old)
        old[..., -fade:] = old[..., -fade:] * (1 - rise) + new[..., :fade] * rise
        sound = torch.cat([old, new[..., fade:]], dim=-1)
        return (torch.cat([images, next_images[overlap:].to(images)]), {"waveform": sound, "sample_rate": rate})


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
                       "StudioVideoTail": StudioVideoTail, "StudioVideoJoin": StudioVideoJoin}
NODE_DISPLAY_NAME_MAPPINGS = {"StudioVideoOutput": "Send Video (Websocket)", "StudioVideoSharpen": "RTX Sharpen (Studio)"}
