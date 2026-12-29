"""A clip's graph and route (graphs/video.py, api/video.py, api/runner.py): H3's sizes, lengths and prompt format, the
person's LoRAs before the turbo one, and the clip told apart from the pictures."""
import asyncio
import json
import struct
from unittest import mock

import pytest

from comfy_modal import seal
from comfy_modal.studio import graph, graphs
from tests.samples import IMG
from tests.test_studio_gate import SELF, client, images, jobs, runner

GOOD = {"prompt": "she waves", "seconds": 5, "quality": "fast", "width": 4, "height": 5}


def _of(g: dict, cls: str) -> list[dict]:
    return [n["inputs"] for n in g.values() if n["class_type"] == cls]


def test_the_canvas_is_h3s_own():
    assert graphs.canvas(1344, 768) == (1344, 768) and graphs.canvas(1024, 1024) == (768, 768)
    for w, h in ((16, 9), (9, 16), (4, 5), (2, 3), (3, 1), (2048, 1365)):
        cw, ch = graphs.canvas(w, h)
        assert cw % 32 == ch % 32 == 0 and cw * ch <= 768 * 1344 * 1.05 and abs(cw / ch - w / h) / (w / h) < 0.05, (w, h)
    assert all(n % 17 == 5 and 0 <= n / 24 - s < 0.25 for s, n in graphs.LENGTHS.items())


def test_from_an_image_the_prompt_ties_it_to_the_first_frame():
    clip = graphs.animate("she waves", "rain", 768, 960, 5, 1, "fast", [], IMG)
    [scene] = _of(clip, "MiniMaxH3ImageToVideo")
    first, _, rest = scene["prompt"].partition("\n\n")
    assert first == "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced."
    assert rest.startswith("integrated_multimodal_description: [Shot 1] ") and "she waves" in rest and "overall_soundscape: rain\n" in rest
    [fit] = _of(clip, "ImageScale")  # cropped to the canvas, where H3 itself would stretch it
    assert scene["first_frame"] and (fit["width"], fit["height"], fit["crop"]) == (scene["width"], scene["height"], "center")
    [words] = _of(graphs.animate("she waves", "", 768, 960, 5, 1, "fast", []), "MiniMaxH3ImageToVideo")
    assert "first_frame" not in words and "<Picture" not in words["prompt"] and "overall_soundscape: Natural" in words["prompt"]


def test_your_loras_run_in_order_and_only_fast_adds_the_turbo_one():
    mine = [("walk.safetensors", 0.8), ("mia.safetensors", 1.0)]
    for quality, steps, more in (("fast", 8, [graphs.video.TURBO[0]]), ("best", 20, [])):
        g = graphs.animate("x", "", 768, 768, 5, 1, quality, mine)
        assert [n["lora_name"] for n in _of(g, "LoraLoaderModelOnly")] == [n for n, _ in mine] + more
        assert _of(g, "BasicScheduler")[0]["steps"] == steps
        last = [k for k, n in g.items() if n["class_type"] == "LoraLoaderModelOnly"][-1]
        assert _of(g, "BasicGuider")[0]["model"][0] == _of(g, "BasicScheduler")[0]["model"][0] == last


def test_a_clip_leaves_with_one_picture_beside_it():
    g = graphs.animate("x", "", 768, 768, 5, 1, "fast", [])
    assert g[_of(g, "SaveImageWebsocket")[0]["images"][0]]["inputs"]["length"] == 1  # its first frame, not all 124
    assert len(_of(g, "StudioVideoOutput")) == 1 and seal.unlisted(g) == []


def _post(body):
    started = {}
    with mock.patch("comfy_modal.studio.api.video.start", lambda b, p, g: started.update(params=p, graph=g) or {"id": "1"}):
        r = client().post("/api/animate", content=json.dumps({"key": {"key": "k", "kid": images.TRANSPORT_KID}, **body}),  # as ASCII
                          headers={"Origin": SELF, "Content-Type": "application/json"})
    return r, started


def test_the_route_starts_a_clip_from_words_or_an_image():
    r, s = _post(GOOD)
    assert r.status_code == 200 and (s["params"]["width"], s["params"]["height"]) == (768, 960)
    assert s["params"]["video"] == {"seconds": 5, "quality": "fast", "sound": ""}
    assert s["params"]["family"] == "h3" and not _of(s["graph"], "StudioImageBase64")
    ref = client().post("/api/images?w=1600&h=900", content=b"sealed" * 8, headers={"Origin": SELF}).json()
    r, s = _post({**GOOD, "image": ref})
    assert r.status_code == 200 and (s["params"]["width"], s["params"]["height"]) == graphs.canvas(1600, 900)  # the image's shape, not the body's
    assert _of(s["graph"], "StudioImageBase64")


@pytest.mark.parametrize("bad", [{"prompt": " "}, {"prompt": "a" * 16001}, {"sound": "a" * 16001}, {"seconds": 6}, {"seconds": "5"},
                                 {"seconds": True}, {"quality": "slow"}, {"quality": ["fast"]}, {"width": 0}, {"width": None}, {"width": 100},
                                 {"loras": [{"name": "../x", "strength": 1}]}, {"loras": [{"name": "x", "strength": 9}]},
                                 {"loras": [{"name": f"{i}", "strength": 1} for i in range(9)]}, {"loras": "x"}, {"seed": -1},
                                 {"width": 10**400, "height": 1}, {"width": 10**400, "height": 10**400}, {"sound": "\ud800"}, {"prompt": "\ud800"},
                                 {"loras": [{"name": "x", "strength": 10**400}]}])
def test_bad_clip_input_is_a_400(bad):
    r, s = _post({**GOOD, **bad})
    assert r.status_code == 400 and not s, r.text


def test_a_deploy_without_the_model_offers_and_starts_none():
    with mock.patch("comfy_modal.studio.api.video.CATALOG", []):
        r, s = _post(GOOD)
    assert r.status_code == 400 and "no video model" in r.text and not s


def test_what_a_clip_keeps_of_its_image_is_the_users_to_say():
    ref = client().post("/api/images?w=1600&h=900", content=b"sealed" * 8, headers={"Origin": SELF}).json()
    said = lambda **more: (lambda s: (_of(s["graph"], "MiniMaxH3ImageToVideo")[0]["prompt"], s["params"]["video"].get("keep")))(_post({**GOOD, **more})[1])  # noqa: E731
    prompt, kept = said(image=ref)
    assert f"continues, keeping {graphs.KEEP}. " in prompt and kept == graphs.KEEP
    assert "continues, keeping the pose. " in said(image=ref, keep="the pose.")[0]
    prompt, kept = said(image=ref, keep=" ")
    assert "<Picture 1> continues. " in prompt and "keeping" not in prompt and kept == ""
    prompt, kept = said(keep="the pose")  # from words there is nothing to keep
    assert "keeping" not in prompt and "<Picture 1>" not in prompt and kept is None


def test_the_clip_is_an_event_of_its_own_and_an_unknown_format_none():
    async def main():
        j = jobs.Job({})
        for fmt in (1, 2, 3, 4):
            runner._handle(j, ("bytes", struct.pack(">II", 1, fmt) + b"x"))
        assert [n for n, _ in j.events] == ["preview", "image", "video"]
    asyncio.run(main())


def test_a_clip_cannot_be_opened_as_a_picture():
    key = b"k" * 32
    frame = seal.seal_frame(key, struct.pack(">II", 1, 3) + b"mp4")
    assert seal.open_(key, frame[8:], aad=struct.pack(">II", 1, 3)) == b"mp4"
    with pytest.raises(seal.SealError):
        seal.open_(key, frame[8:], aad=struct.pack(">II", 1, 2))


def test_the_browser_may_play_what_the_page_opened():
    assert "media-src 'self' blob:" in client().get("/api/transport").headers["content-security-policy"]


def test_the_phone_counts_the_clips_steps():
    g = graphs.animate("x", "", 768, 768, 5, 1, "fast", [])
    assert {g[n]["class_type"] for n in graph.counted(g)} == {"SamplerCustomAdvanced"}
