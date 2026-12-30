"""comfy_nodes/studio_video: a clip leaves as one binary frame the worker can seal like an image's (seal.seal_frame),
told apart from one by its format, and with nothing written beside it."""
import struct
import sys
import types
from unittest import mock

import numpy as np
import pytest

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


class Tensor(np.ndarray):
    """As much of torch as the two nodes use, on numpy: the tests have no torch."""
    def to(self, _):
        return self

    def flip(self, axis):
        return np.flip(self, axis)

    def mean(self, dim, keepdim):
        return np.mean(np.asarray(self), axis=dim, keepdims=keepdim).view(Tensor)

    def std(self, dim, keepdim):
        return np.std(np.asarray(self), axis=dim, keepdims=keepdim).view(Tensor)


TORCH = types.ModuleType("torch")
TORCH.cat = lambda xs, dim=0: np.concatenate(xs, axis=dim).view(Tensor)
TORCH.arange = lambda n: np.arange(n, dtype=float).view(Tensor)
TORCH.linspace = lambda a, b, n: np.linspace(a, b, n).view(Tensor)
TORCH.nn = types.SimpleNamespace(functional=types.SimpleNamespace(
    pad=lambda x, by: np.pad(x[..., :x.shape[-1] + min(by[1], 0)], [(0, 0)] * (x.ndim - 1) + [(0, max(by[1], 0))]).view(Tensor)))
FPS, RATE = 24.0, 32000


def _stretch(first: int, frames: int, samples: int | None = None):
    """Frames that hold their own number as the place of a light pixel, so all are as bright, and the one tone that runs through
    all of them, a little longer than they are."""
    at = np.arange(round(frames / FPS * RATE) + 700 if samples is None else samples) / RATE + first / FPS
    return (np.eye(400)[first:first + frames].reshape(frames, 1, 400, 1).repeat(3, axis=3).view(Tensor),
            {"waveform": np.sin(2 * np.pi * 220 * at).reshape(1, 1, -1).view(Tensor), "sample_rate": RATE})


def _numbers(images):
    return np.asarray(images)[:, 0, :, 0].argmax(axis=1).tolist()


def _whole(images, audio, first: int, frames: int):
    want = np.sin(2 * np.pi * 220 * (np.arange(audio["waveform"].shape[-1]) / RATE + first / FPS))
    return (_numbers(images) == list(range(first, first + frames)) and abs(audio["waveform"].shape[-1] - frames / FPS * RATE) < 2
            and np.abs(audio["waveform"][0, 0] - want).max() < 0.01)


def test_a_clip_and_its_parts_are_every_frame_once_with_the_sound_running_on():
    with mock.patch.dict(sys.modules, {"torch": TORCH}):
        join = _pack({}).StudioVideoJoin().join
        clip, part, after = _stretch(0, 124), _stretch(102, 124), _stretch(204, 124)
        longer = join(*clip, *part, False, 22, FPS)
        assert _whole(*longer, 0, 226)
        assert _whole(*join(*part, *after, True, 22, FPS), 102, 226)
        assert _whole(*join(*longer, *after, True, 22, FPS), 0, 328)


def test_what_repeats_is_kept_from_the_clip_that_was_there():
    with mock.patch.dict(sys.modules, {"torch": TORCH}):
        join = _pack({}).StudioVideoJoin().join
        (mine, sound), (drawn, other) = _stretch(0, 30), _stretch(8, 30)
        drawn = drawn * 0.5  # half as bright: what is drawn again is told from the clip's own
        after, before = join(mine, sound, drawn, other, False, 22, FPS)[0], join(drawn, other, mine, sound, True, 22, FPS)[0]
        assert np.array_equal(after[:26], mine[:26]) and np.array_equal(before[-26:], mine[-26:])


def test_the_colors_of_a_part_start_at_the_clips_and_become_its_own():
    with mock.patch.dict(sys.modules, {"torch": TORCH}):
        join = _pack({}).StudioVideoJoin().join
        rng, (_, sound) = np.random.default_rng(1), _stretch(0, 60)
        scene = 0.3 + 0.2 * rng.random((1, 8, 8, 3)).repeat(60, axis=0)
        clip, flashing = scene.view(Tensor), (scene * 1.2 + 0.1).view(Tensor)
        for images in (join(clip, sound, flashing, sound, False, 22, FPS)[0], join(flashing, sound, clip, sound, True, 22, FPS)[0][::-1]):
            light = np.asarray(images).mean(axis=(1, 2, 3))
            assert len(light) == 98 and np.abs(np.diff(light)).max() < 0.01  # it was 0.18 at the cut
            assert np.allclose(images[:60], clip[:60], atol=1e-6) and np.allclose(images[-10:], flashing[-10:])


def test_clips_of_two_sizes_are_not_joined():
    with mock.patch.dict(sys.modules, {"torch": TORCH}):
        join = _pack({}).StudioVideoJoin().join
        (mine, sound), other = _stretch(0, 30), _stretch(8, 30)[1]
        with pytest.raises(ValueError, match="same size"):
            join(mine, sound, np.zeros((30, 2, 1, 3)).view(Tensor), other, False, 22, FPS)


def test_the_edge_of_a_clip_is_its_last_or_first_frames_with_their_sound():
    with mock.patch.dict(sys.modules, {"torch": TORCH}):
        cut = _pack({}).StudioVideoEdge().cut
        clip = _stretch(0, 124)
        for end, first in ((True, 102), (False, 0)):
            frames, sound = cut(*clip, end, 22, FPS)
            assert _numbers(frames) == list(range(first, first + 22))
            assert sound["waveform"].shape[-1] % 800 == 0  # whole audio latents: H3 would fill one up with silence
            assert abs(sound["waveform"][0, 0, 5] - np.sin(2 * np.pi * 220 * (5 / RATE + first / FPS))) < 0.01
        short = cut(clip[0], {**_stretch(0, 124, samples=140000)[1]}, True, 22, FPS)[1]["waveform"]
        assert short.shape[-1] == 28800 and not short[..., -20000:].any()  # a sound that ended early is silence, not an error
        with pytest.raises(ValueError, match="too short"):
            cut(clip[0][:10], clip[1], True, 22, FPS)
