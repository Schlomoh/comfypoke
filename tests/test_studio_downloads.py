"""Models downloaded from the phone (studio/api/downloads.py, sources.py): what a link leads to, where a file may come from
and go to, and a token that goes to its own site and nowhere else."""
import time
from unittest import mock

import pytest

from comfy_modal import config, links
from tests.test_studio_gate import SELF, client

FILE = "https://huggingface.co/a/b/resolve/main/x.safetensors"
GOOD = {"url": FILE, "name": "x.safetensors", "kind": "lora"}


def _sources():
    from comfy_modal.studio.api import sources  # as the app has it: test_studio_gate loads the api anew
    return sources


class _Aio:
    def __init__(self, fn):
        self.aio = fn


class _Book(dict):
    """A Modal Dict."""
    def __init__(self, *a):
        super().__init__(*a)

        async def items():
            for x in list(dict.items(self)):
                yield x

        async def put(k, v):
            self[k] = v

        async def pop(k, default=None):
            return dict.pop(self, k, default)
        self.items, self.put, self.pop = _Aio(items), _Aio(put), _Aio(pop)


def _call(method, path, body=None, book=None, signed=None, there=()):
    """A request to the studio with Modal and the web replaced; what was spawned, and what the sites were asked."""
    book = _Book() if book is None else book
    spawn = mock.AsyncMock()
    ask = mock.Mock(side_effect=signed or (lambda url, token, hosts: "https://cdn.example/signed"))
    with mock.patch("modal.Dict.from_name", return_value=book), mock.patch("modal.Function.from_name", return_value=mock.Mock(spawn=_Aio(spawn))), \
            mock.patch.object(links, "signed_url", ask), mock.patch("comfy_modal.studio.api.renders.uploads", mock.AsyncMock(return_value=list(there))):
        r = client().request(method, path, json=body, headers={"Origin": SELF})
    return r, book, spawn, ask


def test_a_download_gets_the_signed_link_and_never_the_token():
    r, book, spawn, ask = _call("POST", "/api/downloads", {**GOOD, "token": "hf_secret", "h3": True})
    assert r.status_code == 200, r.text
    [(ticket, entry)] = dict.items(book)
    assert ask.call_args.args == (FILE, "hf_secret", {"huggingface.co"})
    assert spawn.call_args.args == (ticket, "https://cdn.example/signed", "loras", "minimax_h3_x.safetensors")
    assert "hf_secret" not in f"{spawn.call_args}{entry}{r.text}" and entry["state"] == "running"
    _, _, spawn, _ = _call("POST", "/api/downloads", {**GOOD, "kind": "checkpoint"})
    assert spawn.call_args.args[2:] == ("diffusion_models", "x.safetensors")


@pytest.mark.parametrize("bad, code", [
    ({"kind": "vae"}, 400), ({"kind": "../loras"}, 400), ({"name": "../x.safetensors"}, 400), ({"name": ".x.safetensors"}, 400), ({"name": "x.ckpt"}, 400),
    ({"name": "a\\x.safetensors"}, 400), ({"name": "a" * 200 + ".gguf"}, 400), ({"url": "https://example.com/x.safetensors"}, 400),
    ({"url": "http://huggingface.co/a/b/x.safetensors"}, 400), ({"url": "https://me@huggingface.co/a/b"}, 400), ({"url": "a/b"}, 400), ({"url": ""}, 400),
    ({"url": "https://civitai.red/api/download/models/1"}, 400), ({"token": "a b"}, 400), ({"token": "a\nb"}, 400), ({"token": 3}, 400)])
def test_what_a_download_may_not_be(bad, code):
    r, book, spawn, ask = _call("POST", "/api/downloads", {**GOOD, **bad})
    assert r.status_code == code and not book and not spawn.called and not ask.called, r.text


def test_a_file_is_not_downloaded_over_another_nor_twice_nor_three_at_once():
    assert _call("POST", "/api/downloads", GOOD, there=["x.safetensors"])[0].status_code == 409
    turbo = "minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors"  # the deploy brings it (catalog.py)
    assert _call("POST", "/api/downloads", {**GOOD, "name": turbo})[0].status_code == 409
    going = {"state": "running", "at": time.time(), "started": 1}
    assert _call("POST", "/api/downloads", GOOD, _Book({"a": {**going, "name": "x.safetensors"}}))[0].status_code == 409
    two = {k: {**going, "name": k} for k in "ab"}
    assert _call("POST", "/api/downloads", GOOD, _Book(two))[0].status_code == 429
    quiet = {k: {**v, "at": time.time() - 999} for k, v in two.items()}  # both died with their containers
    assert _call("POST", "/api/downloads", GOOD, _Book(quiet))[0].status_code == 200
    r, book, _, _ = _call("POST", "/api/downloads", GOOD, _Book({"a": {**going, "state": "failed", "name": "x.safetensors"}}))
    assert list(dict.keys(book)) == [r.json()["id"]]  # the try that failed is gone from the list


def test_a_link_that_leads_nowhere_starts_nothing_and_says_why():
    r, book, spawn, _ = _call("POST", "/api/downloads", GOOD, signed=links.LinkError("it needs a token"))
    assert r.status_code == 400 and "it needs a token" in r.text and not book and not spawn.called


def test_the_list_shows_how_far_each_is_and_forgetting_one_strikes_it():
    now = time.time()
    book = _Book({"b": {"name": "b", "kind": "lora", "state": "running", "at": now, "started": 2, "done": 5, "total": 9, "rate": 1},
                  "a": {"name": "a", "kind": "lora", "state": "running", "at": now - 999, "started": 1}})
    listed = _call("GET", "/api/downloads", book=book)[0].json()["downloads"]
    assert [(d["id"], d["state"]) for d in listed] == [("a", "failed"), ("b", "running")] and listed[1]["done"] == 5
    assert _call("DELETE", "/api/downloads/b", book=book)[0].status_code == 200 and list(dict.keys(book)) == ["a"]
    assert client(False).get("/api/downloads").status_code == 401


VERSION = {"id": 7, "name": "v2", "baseModel": "MiniMax H3", "trainedWords": ["sl0w"], "model": {"name": "Walk", "type": "LORA"}, "files": [
    {"id": 1, "name": "walk.safetensors", "sizeKB": 2048, "type": "Model"}, {"id": 2, "name": "vae.safetensors", "sizeKB": 1, "type": "VAE"},
    {"id": 3, "name": "walk.zip", "sizeKB": 1, "type": "Model"}]}


@pytest.mark.parametrize("link", ["https://civitai.com/models/5/walk?modelVersionId=7", "https://civitai.com/models/5", "civitai.com/models/5", "https://www.civitai.com/model-versions/7",
                                  "https://civitai.red/api/download/models/7?type=Model"])
def test_a_civitai_link_leads_to_its_files(link):
    asked = []

    def web(url, token, hosts):
        asked.append((url, token, hosts))
        return {"modelVersions": [{"id": 7}, {"id": 6}]} if url.endswith("/models/5") else VERSION
    with mock.patch.object(links, "read_json", web):
        got = _sources().find(link, "secret")
    assert got == {"title": "Walk · v2", "base": "MiniMax H3", "family": "h3", "triggers": ["sl0w"], "files": [
        {"name": "walk.safetensors", "size": 2 * 2**20, "url": "https://civitai.com/api/download/models/7?fileId=1", "kind": "lora"}]}
    assert asked[-1] == ("https://civitai.com/api/v1/model-versions/7", "secret", {"civitai.com"})


def test_a_hugging_face_link_leads_to_a_file_a_folder_or_all_of_it():
    big = 20 * 2**30
    tree = [{"type": "file", "path": p, "size": s} for p, s in (
        ("diffusion_models/m h3.safetensors", big), ("loras/l.safetensors", 9), ("vae/v.safetensors", 9), ("model-00001-of-00002.safetensors", big), ("README.md", 1))]
    tree.append({"type": "directory", "path": "loras", "size": 0})
    asked = []
    with mock.patch.object(links, "read_json", lambda url, *a: asked.append(url) or tree):
        find = lambda link: [(f["name"], f["kind"]) for f in _sources().find(link, None)["files"]]  # noqa: E731
        both = [("m h3.safetensors", "checkpoint"), ("l.safetensors", "lora")]
        assert find("a/b") == find("https://huggingface.co/a/b") == find("huggingface.co/a/b") == both
        assert find("https://huggingface.co/a/b/tree/main/loras") == find("https://hf.co/a/b/blob/main/loras/l.safetensors?download=true") == both[1:]
        assert _sources().find("a/b", None)["files"][0]["url"] == "https://huggingface.co/a/b/resolve/main/diffusion_models/m%20h3.safetensors"
    assert set(asked) == {"https://huggingface.co/api/models/a/b/tree/main?recursive=true"}


@pytest.mark.parametrize("link", ["", "x", "https://example.com/models/5", "https://civitai.com.evil.example/models/5", "https://huggingface.co/a", "https://huggingface.co/datasets/a/b",
                                  "https://civitai.com/images/5", "file:///etc/passwd"])
def test_other_links_ask_nobody(link):
    with mock.patch.object(links, "read_json", side_effect=AssertionError("asked")):
        r = _call("POST", "/api/downloads/find", {"link": link})[0]
    assert r.status_code == 400 and "asked" not in r.text


def test_what_the_site_says_is_not_trusted():
    for odd in ({"model": {"type": "LORA"}, "files": [{"type": "Model"}]}, [], {"model": 3}):
        with mock.patch.object(links, "read_json", return_value=odd):
            assert _call("POST", "/api/downloads/find", {"link": "https://civitai.com/model-versions/7"})[0].status_code == 400
    with mock.patch.object(links, "read_json", return_value={**VERSION, "model": {"name": "x", "type": "Workflows"}}):
        assert "Workflows" in _call("POST", "/api/downloads/find", {"link": "https://civitai.com/model-versions/7"})[0].text


@pytest.mark.parametrize("base, family", [("Krea 2 Turbo", "krea2"), ("Krea-2", "krea2"), ("ZImageBase", "zimage"), ("MiniMax H3", "h3"), ("MiniMax H3 Image", None),
                                          ("minimax_h3_image_vae", None), ("Krea 3", None), ("Flux.1 Krea", None), ("Illustrious", None), ("", None)])
def test_what_a_model_was_made_for_is_a_family_or_none(base, family):
    assert _sources().family(base) == family


def test_the_sites_api_is_asked_on_its_own_hosts_only():
    import email.message
    import io
    import urllib.error
    seen = []

    def open_(request, timeout):
        seen.append((request.full_url, request.get_header("Authorization")))
        headers = email.message.Message()
        headers["Location"] = "https://evil.example/api"
        raise urllib.error.HTTPError(request.full_url, 307, "", headers, io.BytesIO())
    with mock.patch.object(links.urllib.request, "build_opener", return_value=mock.Mock(open=open_)), pytest.raises(links.LinkError):
        links.read_json("https://huggingface.co/api/models/a/b", "secret", links.hosts("HF_TOKEN"))
    assert seen == [("https://huggingface.co/api/models/a/b", "Bearer secret")]


def test_both_download_functions_ship():
    from pathlib import Path
    assert "download, fetch" in (Path(__file__).parents[1] / "modal_app.py").read_text() and config.SAFE_MODEL_TYPES == (".safetensors", ".gguf")
