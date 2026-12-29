"""A text that leaves over the websocket, for the studio's Sort it out: one binary frame as an image is one, with a
format of its own, so that the worker seals it like an image and nobody between reads it. PreviewAny would send it in a
message, in the clear."""
import struct
import time

from server import PromptServer

IMAGE_EVENT = 1  # protocol.BinaryEventTypes.PREVIEW_IMAGE
TEXT = 4  # after 1 JPEG, 2 PNG and 3 MP4 (comfy_nodes/studio_video)


class StudioTextOutput:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"text": ("STRING", {"forceInput": True})}}

    RETURN_TYPES = ()
    FUNCTION = "send"
    OUTPUT_NODE = True
    CATEGORY = "text"

    @classmethod
    def IS_CHANGED(cls, **_):
        return time.time()  # the same prompt again must send its text again

    def send(self, text: str):
        server = PromptServer.instance
        server.send_sync(IMAGE_EVENT, struct.pack(">I", TEXT) + text.encode(), server.client_id)
        return {}


NODE_CLASS_MAPPINGS = {"StudioTextOutput": StudioTextOutput}
NODE_DISPLAY_NAME_MAPPINGS = {"StudioTextOutput": "Send Text (Websocket)"}
