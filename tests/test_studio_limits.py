"""comfy_modal/studio/api: bodies, jobs and the image cache stay inside the one container's memory, bad input is a
400 rather than a 500, and no key means no API (security review S6, S9, S10, S15)."""
import asyncio
import json
from unittest import mock

import pytest
from fastapi import HTTPException

from comfy_modal import config
from tests.test_studio_gate import SELF, client, gate, images, inputs, jobs, runner, upload

GOOD = {"unet": "z_image_turbo_bf16.safetensors", "prompt": "a cat"}


def test_login_refuses_a_large_body_and_anything_but_an_object():
    c = client(False)
    r = c.post("/api/login", content=b"{}", headers={"Content-Type": "application/json", "Content-Length": str(2**30)})
    assert r.status_code == 413
    assert c.post("/api/login", content=b'{"key":"' + b"x" * 5000 + b'"}', headers={"Content-Type": "application/json"}).status_code == 413
    for body in ("[]", '"key"', "null", "nope"):
        assert c.post("/api/login", content=body, headers={"Content-Type": "application/json"}).status_code == 400, body


def test_a_body_without_a_length_is_cut_off_at_the_cap():
    def chunks(n):
        for _ in range(n):
            yield b"x" * 1024
    c = client(False)
    assert c.post("/api/login", content=chunks(8), headers={"Content-Type": "application/json"}).status_code == 413
    r = client().post("/api/images", content=chunks(images.MAX_IMAGE * 3 // 4 // 1024 + 2))
    assert r.status_code == 413


def test_a_deeply_nested_body_is_a_400():
    r = client(False).post("/api/login", content=b"[" * 2000 + b"]" * 2000, headers={"Content-Type": "application/json"})
    assert r.status_code == 400


def test_any_api_body_over_the_cap_is_refused_before_it_is_read():
    r = client().post("/api/generate", content=b"{}", headers={"Content-Type": "application/json", "Content-Length": str(2**31)})
    assert r.status_code == 413


def test_an_image_upload_over_its_cap_is_refused():
    r = client().post("/api/images", content=b"x", headers={"Content-Length": str(images.MAX_IMAGE)})
    assert r.status_code == 413


def test_no_key_means_no_api():
    with mock.patch.object(gate, "KEY", ""):
        assert client().get("/api/transport").status_code == 503
        assert client(False).post("/api/login", json={"key": ""}).status_code == 503


@pytest.mark.parametrize("bad", [
    {"seed": "x"}, {"seed": "9" * 5000}, {"seed": -1}, {"seed": 2**53}, {"seed": 1.5}, {"seed": True}, {"seed": [1]},
    {"seed": float("inf")}, {"steps": float("inf")}, {"prompt": "a" * 16001}, {"negative": "a" * 16001, "cfg": 4},
    {"loras": [{"name": "../x.safetensors", "strength": 1}]}, {"loras": [{"name": "a\\b.safetensors", "strength": 1}]},
    {"loras": [{"name": ".hidden", "strength": 1}]},
])
def test_bad_render_input_is_a_400(bad):
    with pytest.raises(HTTPException) as e:
        inputs.params({**GOOD, **bad})
    assert e.value.status_code == 400


HALF, HUGE = "\ud800", 10**400


def _start(route, bad):
    """The answer of a route to a body that is fine but for `bad`, and how many jobs it started."""
    ref = upload(1024, 1024)
    body = {**GOOD, "key": {"key": "k", "kid": images.TRANSPORT_KID}, "image": ref, "mask": ref, "seconds": 5, "steps": 8, "turbo": True,
            "text": "a cat", "script": "a cat", "dresser": GOOD, **({"unet": None} if route == "animate" else {}), **bad}
    if body.get("blank"):
        body["blank"] = ref
    with mock.patch.object(runner, "_run", mock.AsyncMock()), mock.patch.object(runner.awake, "hold"), mock.patch.dict(jobs.jobs, clear=True):
        r = client().post(f"/api/{route}", content=json.dumps(body), headers={"Origin": SELF, "Content-Type": "application/json"})
        return r, len(jobs.jobs)


@pytest.mark.parametrize("route, good", [
    ("generate", {}), ("write", {"instructions": "Sort."}), ("generate", {"finish": {**GOOD, "denoise": 0.3}}), ("generate", {"face_pass": 0.3}), ("animate", {}), ("inpaint", {"target": "hat"}),
    ("mask", {}), ("body", {}), ("upscale", {}), ("upscale", {"retouch": {**GOOD, "denoise": 0.3}}),
    ("reframe", {"blank": True}), ("reframe", {"change": {**GOOD, "denoise": 0.5}}),
])
def test_the_bodies_below_are_fine_but_for_the_one_value(route, good):
    r, started = _start(route, good)
    assert r.status_code == 200 and started == 1, r.text


@pytest.mark.parametrize("route, bad", [
    ("generate", {"prompt": HALF}), ("generate", {"negative": HALF}), ("generate", {"unet": HALF + ".safetensors"}),
    ("generate", {"loras": [{"name": HALF, "strength": 1}]}), ("animate", {"loras": [{"name": HALF, "strength": 1}]}),
    ("inpaint", {"target": HALF}), ("mask", {"text": HALF}),
    ("generate", {"steps": HUGE}), ("generate", {"cfg": HUGE}), ("generate", {"face_pass": HUGE}), ("generate", {"width": float("inf")}),
    ("generate", {"loras": [{"name": "a", "strength": HUGE}]}), ("generate", {"finish": {**GOOD, "denoise": HUGE}}),
    ("upscale", {"megapixels": HUGE}), ("upscale", {"retouch": {**GOOD, "denoise": HUGE}}),
    ("reframe", {}), ("reframe", {"blank": True, "prompt": ""}), ("reframe", {"blank": True, "prompt": HALF}), ("reframe", {"change": {**GOOD, "denoise": HUGE}}),
    ("reframe", {"change": {**GOOD, "denoise": 0.1}}), ("reframe", {"change": {**GOOD, "prompt": ""}}), ("reframe", {"change": 1}),
    ("mask", {"points": {"positive": [{"x": float("inf"), "y": 1}]}}), ("body", {"box": [0, 0, float("inf"), 1]}),
    ("generate", {"prompt": []}), ("animate", {"prompt": False}), ("animate", {"script": 0}), ("animate", {"script": {}}),
    ("inpaint", {"prompt": False}), ("inpaint", {"target": {}}), ("mask", {"text": False}), ("write", {}), ("write", {"instructions": "a", "text": "a" * 2001}),
])
def test_no_route_starts_a_job_on_a_value_no_field_holds(route, bad):
    r, started = _start(route, bad)
    assert r.status_code == 400 and not started, r.text


@pytest.mark.parametrize("ref", [False, True])
def test_the_side_of_the_one_person_among_others_reaches_the_graph(ref):
    from comfy_modal.studio import graphs
    face = {"unet": "krea2_turbo_bf16.safetensors", "reference": upload(64, 64)} if ref else {"face_pass": 0.3}
    with mock.patch.object(graphs, "graph", wraps=graphs.graph) as made:
        r, started = _start("generate", {**face, "face_side": "right"})
    assert started == 1, r.text
    assert made.call_args.args[-1] == {"side": "right"}
    r, started = _start("generate", {**face, "face_side": "up"})
    assert r.status_code == 400 and not started


def test_pictures_of_the_place_and_the_person_reach_the_graph():
    from comfy_modal.studio import graphs
    krea = {"unet": "krea2_turbo_bf16.safetensors", "face_pass": 0.3}
    for sent, face_pass in (({}, 0.3), ({"place": upload(640, 480)}, None), ({"person": upload(64, 64)}, None), ({"place": upload(640, 480), "person": upload(64, 64)}, None)):
        with mock.patch.object(graphs, "graph", wraps=graphs.graph) as made:
            r, started = _start("generate", {**krea, **sent})
        assert started == 1, r.text
        shown = made.call_args.kwargs["pictures"] or (None, None)
        assert [isinstance(p, str) for p in shown] == ["place" in sent, "person" in sent]  # the image, not its name
        assert made.call_args.args[12] == face_pass  # the pass would redraw the face without its photo, or somebody else's
    r, started = _start("generate", {"unet": "z_image_turbo_bf16.safetensors", "place": upload(640, 480)})
    assert r.status_code == 400 and not started and "Krea 2" in r.text


def test_good_render_input_passes():
    p = inputs.params({**GOOD, "seed": 2**53 - 1, "loras": [{"name": "a.safetensors", "strength": 1}]})
    assert p["seed"] == 2**53 - 1 and 0 <= inputs.params(GOOD)["seed"] < 2**53


def test_only_the_latest_preview_is_kept():
    async def main():
        job = jobs.Job({})
        job.emit("queued", {})
        for frame in ("a" * 100, "b" * 100, "c" * 100):
            job.emit("preview", frame)
        job.emit("image", "d" * 10)
        assert [d for n, d in job.events if n == "preview"] == [None, None, "c" * 100]
        assert job.bytes == 110
    asyncio.run(main())


def test_collected_jobs_go_oldest_first_past_the_memory_budget_and_uncollected_ones_stay():
    async def main():
        old, new, waiting, running = (jobs.Job({}) for _ in range(4))
        for j, at in ((old, 1.0), (new, 2.0), (waiting, 0.5)):
            j.end("done", "x" * 2**20)
            j.ended = at + 1e12  # not past the TTL
        old.delivered = new.delivered = True  # waiting: no phone has fetched it yet
        running.emit("image", "x" * 2**20)
        with mock.patch.dict(jobs.jobs, {j.id: j for j in (old, new, waiting, running)}, clear=True), \
                mock.patch.object(config, "STUDIO_JOB_MEMORY_MB", 3):
            jobs.purge()
            assert set(jobs.jobs) == {new.id, waiting.id, running.id}
        with mock.patch.dict(jobs.jobs, {j.id: j for j in (waiting, running)}, clear=True), \
                mock.patch.object(config, "STUDIO_JOB_MEMORY_MB", 1), pytest.raises(HTTPException) as e:
            runner.start({"key": {"key": ""}}, {}, {})
        assert e.value.status_code == 503
    asyncio.run(main())


def test_the_stream_skips_replaced_previews_and_keeps_its_ids():
    async def main():
        job = jobs.Job({})
        for name, data in (("queued", {}), ("preview", "p1"), ("preview", "p2"), ("preview", "p3"), ("image", "png")):
            job.emit(name, data)
        job.end("done", {"seconds": 1})
        with mock.patch.dict(jobs.jobs, {job.id: job}, clear=True):
            for last, expect in ((None, [0, 3, 4, 5]), ("1", [3, 4, 5])):  # 1: a preview since replaced
                request = mock.Mock(headers={"last-event-id": last} if last else {})
                body = "".join([c async for c in (await runner.events(job.id, request)).body_iterator])
                ids = [int(line[4:]) for line in body.splitlines() if line.startswith("id: ")]
                assert ids == expect and "p3" in body and "p1" not in body and "event: done" in body
        assert job.delivered
    asyncio.run(main())


def test_more_jobs_than_the_cap_get_a_429():
    async def main():
        busy = {str(i): jobs.Job({}) for i in range(config.STUDIO_MAX_JOBS)}
        with mock.patch.dict(jobs.jobs, busy, clear=True), pytest.raises(HTTPException) as e:
            runner.start({"key": {"key": ""}}, {}, {})
        assert e.value.status_code == 429
    asyncio.run(main())


def test_the_image_cache_keeps_a_running_total():
    with mock.patch.object(images, "IMAGE_CACHE", 100), mock.patch.dict(images._images, clear=True), \
            mock.patch.dict(images._cached, {"bytes": 0}):
        c = client()
        for i in range(3):
            assert c.post("/api/images", content=bytes([i]) * 60, headers={"Origin": SELF}).status_code == 200
        assert len(images._images) == 1 and images._cached["bytes"] == 80



def _frame(w, h, **more):
    ref = upload(w, h)
    return _start("reframe", {"image": ref, "blank": None, **more})


def test_a_frame_is_sharpened_only_when_it_is_small():
    assert _frame(512, 640)[1] == 1  # nothing asked, but it has fewer pixels than it comes back with
    for w, h in ((832, 1136), (1232, 768)):  # just over 0.9 MP, and still small for what they come back at
        assert _frame(w, h)[1] == 1
    for w, h in ((1000, 1000), (2048, 1024)):
        r, started = _frame(w, h)
        assert r.status_code == 400 and not started, "it would cost a render and change nothing"


@pytest.mark.parametrize("w, h", [(255, 600), (1300, 400)])
def test_a_frame_too_small_or_too_long_is_refused(w, h):
    r, started = _frame(w, h, change={**GOOD, "denoise": 0.5})
    assert r.status_code == 400 and not started


def test_the_blank_part_is_of_the_frames_size():
    ref, other = upload(1024, 1024), upload(1024, 1008)
    body = {"image": ref, "blank": other, "prompt": "a street", "key": {"key": "k", "kid": images.TRANSPORT_KID}}
    r = client().post("/api/reframe", json=body, headers={"Origin": SELF})
    assert r.status_code == 400 and "size" in r.text
