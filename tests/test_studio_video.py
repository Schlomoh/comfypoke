"""comfy_nodes/studio_video: a clip leaves as one binary frame the worker can seal like an image's (seal.seal_frame),
told apart from one by its format, and with nothing written beside it."""
import struct
import types
from unittest import mock

from comfy_modal.studio.graphs import catalog_files
from tests import comfy_stub


def _pack(saved: dict):
    class Clip:
        def __init__(self, components):
            saved["components"] = components

        def save_to(self, target, **how):
            saved["how"] = how
            target.write(b"mp4 bytes")

    latest = types.ModuleType("comfy_api.latest")
    latest.InputImpl = types.SimpleNamespace(VideoFromComponents=Clip)
    latest.Types = types.SimpleNamespace(VideoComponents=lambda **c: c, VideoContainer=types.SimpleNamespace(MP4="mp4"),
                                         VideoCodec=types.SimpleNamespace(H264="h264", AV1="av1"))
    return comfy_stub.load("studio_video", {}, {"comfy_api": types.ModuleType("comfy_api"), "comfy_api.latest": latest})


def test_the_clip_is_one_frame_with_its_own_format():
    saved, sent = {}, []
    pack = _pack(saved)
    pack.PromptServer.instance = types.SimpleNamespace(client_id="phone", send_sync=lambda *a: sent.append(a))
    pack.StudioVideoOutput().send("frames", 24.0, "sound")
    [(event, data, client)] = sent
    frame = struct.pack(">I", event) + data  # as ComfyUI's server puts the event before the data (server.encode_bytes)
    assert struct.unpack(">II", frame[:8]) == (1, 3) and frame[8:] == b"mp4 bytes"
    assert client == "phone"  # to the one that asked, never to every open socket
    assert saved["components"] == {"images": "frames", "audio": "sound", "frame_rate": 24}
    assert saved["how"] == {"format": "mp4", "codec": "h264"}  # what format 3 means; and no metadata, which would carry the prompt


def test_the_same_prompt_again_sends_its_clip_again():
    pack = _pack({})
    assert pack.StudioVideoOutput.OUTPUT_NODE
    with mock.patch.object(pack.time, "time", side_effect=[1.0, 2.0]):  # ComfyUI skips a node whose value is the last one's
        assert pack.StudioVideoOutput.IS_CHANGED(images=None) != pack.StudioVideoOutput.IS_CHANGED(images=None)


def test_the_video_model_is_not_offered_for_images():
    assert not any("minimax_h3" in f for f in catalog_files())
