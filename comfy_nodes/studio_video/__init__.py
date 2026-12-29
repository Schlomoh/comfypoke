"""A clip that leaves over the websocket, for the studio's videos.

SaveVideo writes to the output folder, which is the io volume, and the studio keeps its runs off that volume (see
Worker.run). This node encodes the clip in memory and sends it as SaveImageWebsocket sends an image: one binary frame,
event 1 (ComfyUI's image event), with a format of its own after its 1 for JPEG and 2 for PNG.
"""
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
                "optional": {"audio": ("AUDIO",)}}

    RETURN_TYPES = ()
    FUNCTION = "send"
    OUTPUT_NODE = True
    CATEGORY = "video"

    @classmethod
    def IS_CHANGED(cls, **_):
        return time.time()  # the same prompt again must send its clip again, not count as already done

    def send(self, images, fps: float, audio=None):
        mp4 = io.BytesIO()
        clip = InputImpl.VideoFromComponents(Types.VideoComponents(images=images, audio=audio, frame_rate=Fraction(fps)))
        clip.save_to(mp4, format=Types.VideoContainer.MP4, codec=Types.VideoCodec.H264)  # no metadata: it would hold the prompt
        server = PromptServer.instance
        server.send_sync(IMAGE_EVENT, struct.pack(">I", MP4) + mp4.getvalue(), server.client_id)
        return {}


NODE_CLASS_MAPPINGS = {"StudioVideoOutput": StudioVideoOutput}
NODE_DISPLAY_NAME_MAPPINGS = {"StudioVideoOutput": "Send Video (Websocket)"}
