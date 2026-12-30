"""A clip's graph and route (graphs/video.py, api/video.py, api/runner.py): H3's sizes, lengths and prompt format, the
person's LoRAs before the turbo one, and the clip told apart from the pictures."""
import asyncio
import json
import struct
from unittest import mock

import pytest

from comfy_modal import config, seal
from comfy_modal.studio import graph, graphs
from tests.samples import IMG
from tests.test_studio_gate import SELF, client, images, jobs, runner, upload

GOOD = {"prompt": "she waves", "script": "she waves", "seconds": 5, "steps": 8, "turbo": True, "width": 4, "height": 5}


def _of(g: dict, cls: str) -> list[dict]:
    return [n["inputs"] for n in g.values() if n["class_type"] == cls]


def test_the_canvas_is_h3s_own():
    assert graphs.canvas(1344, 768) == (1344, 768) and graphs.canvas(1024, 1024) == (768, 768)
    for w, h in ((16, 9), (9, 16), (4, 5), (2, 3), (3, 1), (2048, 1365)):
        cw, ch = graphs.canvas(w, h)
        assert cw % 32 == ch % 32 == 0 and cw * ch <= 768 * 1344 * 1.05 and abs(cw / ch - w / h) / (w / h) < 0.05, (w, h)
    assert all(n % 17 == 5 and 0 <= n / 24 - s < 0.25 for s, n in graphs.LENGTHS.items())


def test_from_an_image_the_prompt_ties_it_to_the_first_frame():
    clip = graphs.animate("she waves", 768, 960, 5, 1, [], IMG)
    [scene] = _of(clip, "MiniMaxH3ImageToVideo")
    assert scene["prompt"] == ("For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced."
                               "\n\nshe waves")
    [fit] = _of(clip, "ImageScale")  # cropped to the canvas, where H3 itself would stretch it
    assert scene["first_frame"] and (fit["width"], fit["height"], fit["crop"]) == (scene["width"], scene["height"], "center")
    [words] = _of(graphs.animate("she waves", 768, 960, 5, 1, []), "MiniMaxH3ImageToVideo")
    assert "first_frame" not in words and words["prompt"] == "she waves"


def test_a_last_frame_is_fitted_like_the_first_and_tied_to_the_clips_real_end():
    g = graphs.animate("she waves", 768, 960, 5, 1, [], IMG, last_b64=IMG)
    [scene] = _of(g, "MiniMaxH3ImageToVideo")
    assert scene["last_frame"] != scene["first_frame"] and len(_of(g, "ImageScale")) == 2
    assert scene["prompt"].startswith("How the reference pictures align") and "Picture 2 (from Shot 1) aligns with the 5.17-second mark" in scene["prompt"]
    assert scene["prompt"].endswith("\n\nshe waves")


def test_the_route_takes_a_last_frame_only_beside_a_first():
    a, b = upload(1600, 900), upload(1600, 901)
    r, s = _post({**GOOD, "image": a, "last": b})
    assert r.status_code == 200 and len(_of(s["graph"], "StudioImageBase64")) == 2 and s["params"]["video"]["ends"] is True
    r, s = _post({**GOOD, "last": b})
    assert r.status_code == 400 and not s


def test_your_loras_run_in_order_and_only_turbo_adds_its_own():
    mine = [("walk.safetensors", 0.8), ("mia.safetensors", 1.0)]
    for turbo, more in ((True, [graphs.video.TURBO[0]]), (False, [])):
        g = graphs.animate("x", 768, 768, 5, 1, mine, run=graphs.Run(turbo=turbo, steps=11))
        assert [n["lora_name"] for n in _of(g, "LoraLoaderModelOnly")] == [n for n, _ in mine] + more
        assert _of(g, "BasicScheduler")[0]["steps"] == 11
        last = [k for k, n in g.items() if n["class_type"] == "LoraLoaderModelOnly"][-1]
        assert _of(g, "BasicGuider")[0]["model"][0] == _of(g, "BasicScheduler")[0]["model"][0] == last


def test_a_clip_leaves_with_one_picture_beside_it():
    g = graphs.animate("x", 768, 768, 5, 1, [])
    assert g[_of(g, "SaveImageWebsocket")[0]["images"][0]]["inputs"]["length"] == 1  # its first frame, not all 124
    assert _of(g, "StudioVideoOutput")[0]["crf"] == graphs.video.CRF < 20  # finer than the encoder's own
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
    assert s["params"]["video"] == {"seconds": 5, "turbo": True, "sampler": "res_multistep", "scheduler": "simple", "script": "she waves"}
    assert s["params"]["family"] == "h3" and not _of(s["graph"], "StudioImageBase64")
    ref = upload(1600, 900)
    r, s = _post({**GOOD, "image": ref})
    assert r.status_code == 200 and (s["params"]["width"], s["params"]["height"]) == graphs.canvas(1600, 900)  # the image's shape, not the body's
    assert _of(s["graph"], "StudioImageBase64")


@pytest.mark.parametrize("bad", [{"script": " "}, {"script": None}, {"prompt": "a" * 16001}, {"script": "a" * 16001}, {"seconds": 6}, {"seconds": "5"},
                                 {"seconds": True}, {"steps": None}, {"steps": 0}, {"steps": 31}, {"steps": 8.5}, {"steps": True}, {"turbo": None}, {"turbo": 1},
                                 {"unet": "a/h3.safetensors"}, {"unet": "h3.ckpt"}, {"unet": "krea2_turbo_bf16.safetensors"}, {"unet": ".safetensors"}, {"sampler": "ddpm"}, {"scheduler": "karras"}, {"width": 0}, {"width": None}, {"width": 100},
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


def test_a_clip_runs_with_the_checkpoint_and_sampling_asked_for():
    _, s = _post({**GOOD, "unet": "remix_h3_turbo.safetensors", "steps": 6, "turbo": False, "sampler": "er_sde", "scheduler": "beta"})
    g, p = s["graph"], s["params"]
    assert _of(g, "UNETLoader")[0]["unet_name"] == p["unet"] == "remix_h3_turbo.safetensors" and not _of(g, "LoraLoaderModelOnly")
    assert _of(g, "KSamplerSelect")[0]["sampler_name"] == p["video"]["sampler"] == "er_sde"
    assert (_of(g, "BasicScheduler")[0]["scheduler"], _of(g, "BasicScheduler")[0]["steps"], p["steps"]) == ("beta", 6, 6)
    _, s = _post(GOOD)
    assert s["params"]["unet"] == graphs.H3 and s["params"]["video"]["sampler"] == "res_multistep"
    _, s = _post({**GOOD, "unet": "h3.gguf"})
    assert _of(s["graph"], "UnetLoaderGGUF")[0]["unet_name"] == "h3.gguf"


@pytest.mark.parametrize("name, h3", [
    ("minimax_h3_fl2va_pruned_int8_convrot.safetensors", True), ("FeiHou_MiniMax-H3_Remix_v0.6.safetensors", True), ("Minimax H3 look.safetensors", True),
    ("MMH3-FPOV-000160.safetensors", True), ("H3电影感V2.0.safetensors", True), ("h3-realism-people.safetensors", True), ("MiniMaxH3.safetensors", True),
    ("krea2_turbo_bf16.safetensors", False), ("batch3.safetensors", False), ("epoch30.safetensors", False), ("sh3ll.safetensors", False), ("h30.safetensors", False),
])
def test_a_file_for_h3_is_known_by_its_name(name, h3):
    assert config.is_h3(name) == h3
    assert config.is_h3(config.h3_name(name)) and config.h3_name(name).endswith(name) and config.h3_name(config.h3_name(name)) == config.h3_name(name)


def test_h3_files_are_offered_for_clips_and_never_for_images():
    volume = {"diffusion_models": ["remix_h3_Turbo.safetensors", graphs.REF, "h3_Hybrid.safetensors", "my_zit.safetensors"], "loras": ["h3_walk.safetensors", "grain.safetensors"]}
    with mock.patch("comfy_modal.studio.api.renders.uploads", mock.AsyncMock(side_effect=lambda folder, *_: volume[folder])):
        listed = client().get("/api/models").json()
    files = [m["file"] for m in listed["models"]]
    assert "my_zit.safetensors" in files and not any(config.is_h3(f) for f in files)
    frames, both = {"frames": True, "references": False}, {"frames": True, "references": True}
    assert listed["video"]["models"] == [
        {"file": graphs.H3, "verified": True, "turbo": False, **frames},
        {"file": graphs.REF, "verified": True, "turbo": False, "frames": False, "references": True},  # once, uploaded by hand too
        {"file": "remix_h3_Turbo.safetensors", "verified": False, "turbo": True, **frames},
        {"file": "h3_Hybrid.safetensors", "verified": False, "turbo": False, **both}]
    assert listed["video"]["references"] == {"unet": graphs.REF, "max": 9}
    assert listed["video"]["first_frame"] == graphs.FIRST_FRAME  # the app shows it as it is sent
    assert listed["loras"] == volume["loras"] and listed["video"]["loras"] == ["h3_walk.safetensors"]


def test_from_references_h3_gets_every_image_in_order_and_its_own_model():
    refs = [upload(64, 64), upload(80, 64)]
    r, s = _post({**GOOD, "references": refs})
    g = s["graph"]
    assert r.status_code == 200 and s["params"]["video"]["references"] == 2 and (s["params"]["width"], s["params"]["height"]) == (768, 960)
    [scene] = _of(g, "MiniMaxH3ReferenceToVideo")
    sent = [g[scene[f"ref_images.ref_image_{i}"][0]]["inputs"]["data"] for i in range(2)]
    assert sent == [images._images[ref["ref"]][0] for ref in refs] and scene["prompt"] == "she waves"  # no first-frame line
    assert s["params"]["unet"] == _of(g, "UNETLoader")[0]["unet_name"] == graphs.REF
    assert [n["lora_name"] for n in _of(g, "LoraLoaderModelOnly")] == [graphs.REF_TURBO[0]]
    assert not _of(g, "MiniMaxH3ImageToVideo") and seal.unlisted(g) == []
    _, s = _post({**GOOD, "references": refs, "unet": "h3_hybrid.safetensors", "turbo": False})
    assert _of(s["graph"], "UNETLoader")[0]["unet_name"] == "h3_hybrid.safetensors" and not _of(s["graph"], "LoraLoaderModelOnly")


@pytest.mark.parametrize("bad", [{"image": True}, {"n": 10}, {"unet": graphs.H3}, {"references": "x"}, {"references": [1]}, {"references": {"ref": "x"}}])
def test_references_that_cannot_run_are_a_400(bad):
    ref = upload(64, 64)
    body = {**GOOD, "references": [ref] * bad.pop("n", 1), **bad}
    r, s = _post({**body, "image": ref} if "image" in bad else body)
    assert r.status_code == 400 and not s, r.text


def test_a_checkpoint_for_references_starts_no_clip_from_words_and_a_deploy_without_one_offers_none():
    r, s = _post({**GOOD, "unet": graphs.REF})
    assert r.status_code == 400 and "references" in r.text and not s
    without = [m for m in graphs.models.CATALOG if not m.file.endswith(graphs.REF)]
    with mock.patch("comfy_modal.studio.api.video.CATALOG", without), mock.patch("comfy_modal.studio.api.renders.uploads", mock.AsyncMock(return_value=[])):
        r, s = _post({**GOOD, "references": [upload(64, 64)]})
        offered = client().get("/api/models").json()["video"]
    assert r.status_code == 400 and not s and offered["references"] is None
    assert graphs.REF not in [m["file"] for m in offered["models"]]


def test_h3_reads_the_script_and_the_library_the_short_prompt():
    _, s = _post({**GOOD, "prompt": "Waves.", "script": "[Shot 1] She waves.\n\nnon_diegetic_music: N/A"})
    assert _of(s["graph"], "MiniMaxH3ImageToVideo")[0]["prompt"] == s["params"]["video"]["script"] == "[Shot 1] She waves.\n\nnon_diegetic_music: N/A"
    assert s["params"]["prompt"] == "Waves."


def test_the_clip_is_an_event_of_its_own_and_an_unknown_format_none():
    async def main():
        j = jobs.Job({})
        for fmt in (1, 2, 3, 4, 5):
            runner._handle(j, ("bytes", struct.pack(">II", 1, fmt) + b"x"))
        assert [n for n, _ in j.events] == ["preview", "image", "video", "text"]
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
    g = graphs.animate("x", 768, 768, 5, 1, [])
    assert {g[n]["class_type"] for n in graph.counted(g)} == {"SamplerCustomAdvanced"}


def _links(g: dict, cls: str) -> list[str]:
    return [g[v[0]]["class_type"] for n in g.values() if n["class_type"] == cls for v in n["inputs"].values() if isinstance(v, list)]


def test_a_clip_is_doubled_before_it_is_sharpened_and_keeps_its_sound():
    both = graphs.enhance(IMG, 1080, 1352, True, True)
    assert _links(both, "StudioVideoSharpen") == ["FrameInterpolate"]  # the other way round takes twice the memory
    [out] = _of(both, "StudioVideoOutput")
    assert out["fps"] == 48 and both[out["audio"][0]]["class_type"] == "StudioVideoBase64" and out["audio"][1] == 1
    sharper = graphs.enhance(IMG, 1080, 1352, True, False)
    assert _of(sharper, "StudioVideoOutput")[0]["fps"] == 24 and not _of(sharper, "FrameInterpolate")
    assert not _of(graphs.enhance(IMG, 768, 960, False, True), "StudioVideoSharpen")
    assert graphs.enhanced(1344, 768) == (1888, 1080) and graphs.enhanced(1200, 1600) == (1200, 1600)
    assert max(graphs.enhanced(2016, 512)) <= 4096 and max(graphs.enhanced(*graphs.canvas(300, 900))) <= 4096


def test_the_route_enhances_a_clip_by_what_is_asked():
    def post(body):
        started = {}
        with mock.patch("comfy_modal.studio.api.video.start", lambda b, p, g: started.update(params=p, graph=g) or {"id": "1"}):
            r = client().post("/api/enhance", content=json.dumps({"key": {"key": "k", "kid": images.TRANSPORT_KID}, **body}),
                              headers={"Origin": SELF, "Content-Type": "application/json"})
        return r, started
    good = {"clip": upload(1344, 768), "sharper": True, "smoother": False, "seconds": 5}
    r, s = post(good)
    assert r.status_code == 200 and (s["params"]["width"], s["params"]["height"]) == (1888, 1080), r.text
    assert (_of(s["graph"], "StudioVideoSharpen")[0]["width"], s["params"]["video"]) == (1888, {"seconds": 5})
    for bad in ({"sharper": False}, {"sharper": "yes"}, {"clip": None}, {"clip": upload(5000, 768)}, {"smoother": True, "seconds": 20}):
        r, s = post({**good, **bad})
        assert r.status_code == 400 and not s, bad


def test_a_sealed_clip_in_the_prompt_is_opened_like_a_picture():
    key = bytes(32)
    import base64
    sent = base64.b64encode(seal.seal(key, b"mp4")).decode()
    g = seal.open_prompt(key, graphs.enhance(sent, 1080, 1352, True, False))
    assert base64.b64decode(_of(g, "StudioVideoBase64")[0]["data"]) == b"mp4"


def test_a_black_clip_is_said_in_words():
    async def main():
        j = jobs.Job({})
        runner._handle(j, ("json", {"type": "execution_error", "data": {"exception_message": "StudioVideoSharpen failed: BlackPicture"}}))
        assert "black clip" in j.events[-1][1]["message"]
    asyncio.run(main())


CLIP, PICTURE = graphs.Stop("Y2xpcA==", True), graphs.Stop(IMG, False)


def _part(before=None, after=None):
    g = graphs.part("she walks off", 1024, 768, 5, 7, [], before=before, after=after)
    assert seal.unlisted(g) == []
    return g, _of(g, "StudioVideoJoin"), sorted(_of(g, "MiniMaxH3AddGuide"), key=lambda n: n["frame_idx"])


def test_a_part_goes_on_from_the_clips_last_frames_and_is_joined_to_it():
    g, [joined], [guide] = _part(CLIP)
    [edge] = _of(g, "StudioVideoEdge")
    assert edge["frames"] == joined["overlap"] == graphs.EDGE and edge["frames"] % 17 == 5  # else H3 crops the guide
    assert edge["end"] and guide["frame_idx"] == 0 and {g[guide[k][0]]["class_type"] for k in ("image", "audio")} == {"StudioVideoEdge"}
    assert _links(g, "BasicGuider").count("MiniMaxH3AddGuide") == 1  # what is sampled is the guided one
    assert g[joined["images"][0]]["class_type"] == "StudioVideoBase64" and g[joined["next_images"][0]]["class_type"] == "VAEDecode"
    [out] = _of(g, "StudioVideoOutput")
    assert not joined["keep_next"] and {g[out[k][0]]["class_type"] for k in ("images", "audio")} == {"StudioVideoJoin"} and out["crf"] == graphs.video.CRF
    [scene] = _of(g, "MiniMaxH3ImageToVideo")
    assert "first_frame" not in scene and "last_frame" not in scene and scene["prompt"] == "she walks off"


def test_a_part_before_a_clip_ends_on_its_first_frames():
    g, [joined], [guide] = _part(after=CLIP)
    assert not _of(g, "StudioVideoEdge")[0]["end"] and guide["frame_idx"] + graphs.EDGE == graphs.LENGTHS[5]
    assert joined["keep_next"] and g[joined["images"][0]]["class_type"] == "VAEDecode" and g[joined["next_images"][0]]["class_type"] == "StudioVideoBase64"


def test_a_part_between_two_clips_meets_both():
    g, joins, [first, last] = _part(CLIP, graphs.Stop("bmV4dA==", True))
    assert (first["frame_idx"], last["frame_idx"]) == (0, graphs.LENGTHS[5] - graphs.EDGE)
    assert g[last["positive"][0]]["class_type"] == "MiniMaxH3AddGuide"  # one guide after the other: both are sampled
    [inner], [outer] = [j for j in joins if not j["keep_next"]], [j for j in joins if j["keep_next"]]
    data = lambda link: g[link[0]]["inputs"].get("data")  # noqa: E731
    assert data(inner["images"]) == CLIP.b64 and data(outer["next_images"]) == "bmV4dA==" and g[outer["images"][0]]["inputs"] == inner


def test_a_picture_is_the_first_or_last_frame_and_said_so():
    g, _, _ = _part(CLIP, PICTURE)
    [scene] = _of(g, "MiniMaxH3ImageToVideo")
    assert "last_frame" in scene and "first_frame" not in scene and "5.17-second mark" in scene["prompt"]
    g, _, _ = _part(PICTURE, CLIP)
    [scene] = _of(g, "MiniMaxH3ImageToVideo")
    assert "first_frame" in scene and "last_frame" not in scene and scene["prompt"].startswith(graphs.FIRST_FRAME)


def test_a_part_is_reminded_of_who_is_in_it():
    g = graphs.part("she sits", 1024, 768, 5, 7, [], graphs.Run(graphs.REF), CLIP, PICTURE, "ZmFjZQ==")
    [scene] = _of(g, "MiniMaxH3ReferenceToVideo")
    assert g[scene["ref_images.ref_image_0"][0]]["inputs"]["data"] == "ZmFjZQ==" and scene["prompt"] == "she sits"
    picture, clip = sorted(_of(g, "MiniMaxH3AddGuide"), key=lambda n: -n["frame_idx"])
    assert picture["frame_idx"] == graphs.LENGTHS[5] - 1 and "audio" not in picture and clip["frame_idx"] == 0
    assert g[_of(g, "BasicGuider")[0]["conditioning"][0]]["inputs"] == clip and g[clip["positive"][0]]["inputs"] == picture
    assert graphs.REF_TURBO[0] in [n["lora_name"] for n in _of(g, "LoraLoaderModelOnly")] and seal.unlisted(g) == []


def test_every_size_a_clip_is_made_at_can_go_on_and_a_sharper_one_not():
    for w in range(256, 4097, 60):
        for h in range(max(256, w // 3 + 1), min(4096, 3 * w), 60):
            assert graphs.drawn_at(*graphs.canvas(w, h)), (w, h)
    assert not graphs.drawn_at(1888, 1080) and not graphs.drawn_at(1080, 1080)


def test_the_route_makes_a_part_beside_what_is_sent():
    def post(body):
        started = {}
        with mock.patch("comfy_modal.studio.api.video.start", lambda b, p, g: started.update(params=p, graph=g) or {"id": "1"}):
            r = client().post("/api/extend", content=json.dumps({"key": {"key": "k", "kid": images.TRANSPORT_KID}, **body}),
                              headers={"Origin": SELF, "Content-Type": "application/json"})
        return r, started
    a, b, png = upload(1344, 768), upload(1344, 768), upload(640, 480)
    good = {"clip": a, "script": "she walks off", "prompt": "She walks off", "seconds": 8, "steps": 8, "turbo": True, "seed": 3}
    r, s = post(good)
    assert r.status_code == 200, r.text
    assert (s["params"]["kind"], s["params"]["family"], s["params"]["video"]["seconds"], s["params"]["width"]) == ("extend", "h3", 8, 1344)
    assert _of(s["graph"], "MiniMaxH3ImageToVideo")[0]["length"] == graphs.LENGTHS[8]
    r, s = post({**good, "reference": png, "unet": graphs.REF})
    assert r.status_code == 200 and _of(s["graph"], "MiniMaxH3ReferenceToVideo"), r.text
    for more, ends, picture in (({}, [True], None), ({"last": png}, [True], "last_frame"), ({"clip": None, "next": b}, [False], None),
                                ({"clip": None, "image": png, "next": b}, [False], "first_frame"), ({"next": b}, [True, False], None)):
        g = post({**good, **more})[1]["graph"]
        assert [n["end"] for n in _of(g, "StudioVideoEdge")] == ends and [not n["keep_next"] for n in _of(g, "StudioVideoJoin")] == ends, more
        assert {"first_frame", "last_frame"} & set(_of(g, "MiniMaxH3ImageToVideo")[0]) == ({picture} if picture else set()), more
    for more, joins in (({"last": png}, 1), ({"clip": None, "image": png, "next": b}, 1), ({"next": b}, 2)):
        r, s = post({**good, **more})
        assert r.status_code == 200 and len(_of(s["graph"], "StudioVideoJoin")) == joins, r.text
    for bad in ({"clip": None}, {"clip": None, "image": png, "last": png}, {"image": png}, {"next": b, "last": png}, {"next": upload(768, 1344)},
                {"script": " "}, {"seconds": 7}, {"clip": upload(1888, 1080)}, {"unet": graphs.REF}, {"reference": png, "unet": graphs.H3}):
        r, s = post({**good, **bad})
        assert r.status_code == 400 and not s, bad


def test_the_app_knows_how_long_a_part_is():
    with mock.patch("comfy_modal.studio.api.renders.uploads", mock.AsyncMock(return_value=[])):
        said = client().get("/api/models").json()["video"]
    assert said["extend"]["lengths"]["5"] == 124 / 24 and said["extend"]["overlap"] == 22 / 24 and said["extend"]["longest"] == graphs.LONGEST
    assert said["enhance_both"] == graphs.BOTH_UP_TO
