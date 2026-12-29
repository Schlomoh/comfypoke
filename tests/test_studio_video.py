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


class _Frame(str):
    """A frame that is only a name, through the tensor calls the node makes."""
    def _same(self, *_):
        return self
    cuda = movedim = contiguous = clone = cpu = _same


class _Frames(dict):
    """Frames by index, with how bright they are."""
    def __init__(self, frames=(), light=0.5):
        super().__init__(enumerate(frames))
        self.light = light
    __iter__ = lambda self: iter(self.values())  # noqa: E731
    mean = lambda self: self.light  # noqa: E731
    clamp_ = lambda self, *_: None  # noqa: E731


def _sharpen(light):
    """The node run on three frames, with NVIDIA's library and torch played: what came out, its shape, the effects loaded."""
    pack, made, out = _pack({}), [], _Frames(light=light)
    shapes = []

    class Effect:
        def __init__(self, quality):
            made.append(self)
            self.load = lambda: None
        def run(self, frame):
            return types.SimpleNamespace(image=_Frame(f"{frame}@{self.output_width}x{self.output_height}"))

    mm = types.SimpleNamespace(free_memory=lambda *_: None, get_torch_device=lambda: "cuda")
    comfy = types.ModuleType("comfy")
    comfy.model_management, comfy.utils = mm, types.SimpleNamespace(ProgressBar=lambda n: types.SimpleNamespace(update=lambda k: None))
    fakes = {"comfy": comfy, "comfy.model_management": mm, "comfy.utils": comfy.utils,
             "nvvfx": types.SimpleNamespace(VideoSuperRes=Effect, QualityLevel={"HIGHBITRATE_ULTRA": 4}),
             "torch": types.SimpleNamespace(empty=lambda shape: shapes.append(shape) or out, from_dlpack=lambda x: x)}
    with mock.patch.dict("sys.modules", fakes):
        node = pack.StudioVideoSharpen()
        frames = _Frames([_Frame(c) for c in "abc"])
        try:
            node.sharpen(frames, 1888, 1080)
            node.sharpen(frames, 1888, 1080)
        except pack.BlackPicture:
            return None, shapes, made
    return dict(out), shapes, made


def test_every_frame_is_sharpened_into_its_own_place_with_one_loaded_effect():
    out, shapes, made = _sharpen(0.5)
    assert out == {i: f"{c}@1888x1080" for i, c in enumerate("abc")}
    assert shapes[0] == (3, 1080, 1888, 3) and len(made) == 1  # a new effect for every clip leaks memory


def test_a_black_result_is_an_error_not_a_clip():
    assert _sharpen(0.001)[0] is None


def test_a_clip_in_the_prompt_gives_its_frames_and_its_sound():
    pack, read = _pack({}), []
    class Images:
        def __getitem__(self, at):
            return types.SimpleNamespace(float=lambda: ("rgb", at[-1]))
    clip = types.SimpleNamespace(images=Images(), audio="sound")
    pack.InputImpl.VideoFromFile = lambda f: read.append(f.read()) or types.SimpleNamespace(get_components=lambda: clip)
    assert pack.StudioVideoBase64().load("bXA0") == (("rgb", slice(None, 3)), "sound") and read == [b"mp4"]
