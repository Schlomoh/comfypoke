"""comfy_modal/links.py: a download token goes only to its own hosts, and Modal gets the signed CDN link, never the token
(security review S8). comfy_modal/fetch.py: only safetensors and gguf unless asked (S22)."""
import http.client
import re
import sys
from pathlib import Path
from unittest import mock

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "tools"))
import fetch as tool  # noqa: E402

from comfy_modal import config, links  # noqa: E402

HF = links.hosts("HF_TOKEN")
CIVITAI = links.hosts("CIVITAI_TOKEN")
FILE = "https://huggingface.co/a/b/resolve/main/m.safetensors"


def test_tokens_go_only_to_their_hosts_over_https():
    assert links.trusted("https://huggingface.co/a/b", HF) and links.trusted("https://cdn.huggingface.co/x", HF)
    for url in ("http://huggingface.co/a", "https://huggingface.co.evil.example/a", "https://evilhuggingface.co/a",
                "https://me:pw@huggingface.co/a", "https://example.com/a"):
        assert not links.trusted(url, HF), url
    assert links.hosts("CIVITAI_TOKEN", "civitai.red, mirror.example") == {"civitai.com", "civitai.red", "mirror.example"}


def _web(pages: dict):
    """Answers as `pages` says, by URL and whether the token came along, recording both."""
    seen = []

    def ask(url, token):
        seen.append((url, token))
        return pages[url, bool(token)]
    return mock.patch.object(links, "_ask", ask), seen


def _to(url):
    return 302, "text/plain", url


SERVED = (200, "application/octet-stream", "")
REFUSED = (401, "text/plain", "")


def test_modal_gets_the_first_link_off_the_tokens_hosts():
    cached, cdn = "https://huggingface.co/api/resolve-cache/x", "https://us.aws.cdn.hf.co/signed?x=1"
    web, seen = _web({(FILE, True): _to("/api/resolve-cache/x"), (cached, False): REFUSED, (cached, True): _to(cdn)})
    with web:
        assert links.signed_url(FILE, "secret", HF) == cdn
    assert seen == [(FILE, "secret"), (cached, None), (cached, "secret")]  # the CDN never sees it


def test_a_signed_link_on_the_tokens_own_host_needs_no_token():
    page, signed = "https://civitai.com/api/download/models/1", "https://b2.civitai.com/file/m.safetensors?Authorization=x"
    web, seen = _web({(page, True): _to(signed), (signed, False): SERVED})
    with web:
        assert links.signed_url(page, "secret", CIVITAI) == signed
    assert (signed, "secret") not in seen


@pytest.mark.parametrize("answer", [(503, "text/plain", ""), _to("https://civitai.com/elsewhere")])
def test_past_the_first_question_the_token_goes_only_where_it_is_asked_for(answer):
    page, signed = "https://civitai.com/api/download/models/1", "https://b2.civitai.com/file/m.safetensors"
    web, seen = _web({(page, True): _to(signed), (signed, False): answer, ("https://civitai.com/elsewhere", False): (404, "text/plain", "")})
    with web, pytest.raises(links.LinkError):
        links.signed_url(page, "secret", CIVITAI)
    assert [u for u, token in seen if token] == [page]


@pytest.mark.parametrize("broken", [http.client.RemoteDisconnected("x"), http.client.InvalidURL("bad /m?sig=secret"), OSError("/m?sig=secret"), TimeoutError()])
def test_a_broken_answer_is_an_error_without_the_link(broken):
    with mock.patch.object(links.urllib.request, "build_opener", return_value=mock.Mock(open=mock.Mock(side_effect=broken))), \
            pytest.raises(links.LinkError, match="could not reach huggingface.co") as e:
        links._ask(FILE, "secret")
    assert "secret" not in str(e.value)


def test_a_public_file_needs_no_token():
    cdn = "https://us.aws.cdn.hf.co/signed"
    web, _ = _web({(FILE, False): _to(cdn)})
    with web:
        assert links.signed_url(FILE, None, HF) == cdn


@pytest.mark.parametrize("answer, says", [(SERVED, "--local"), ((200, "text/html", ""), "token"), (REFUSED, "token"),
                                          ((404, "text/plain", ""), "404"), (_to("http://huggingface.co/a"), "not https")])
def test_what_is_no_link_for_modal_is_an_error_without_the_token(answer, says):
    web, _ = _web({(FILE, True): answer})
    with web, pytest.raises(links.LinkError, match=says) as e:
        links.signed_url(FILE, "secret", HF)
    assert "secret" not in str(e.value)


def test_the_modal_function_takes_no_token_and_refuses_pickles_unless_asked():
    import ast
    source = (Path(__file__).parents[1] / "comfy_modal" / "fetch.py").read_text()  # importing it needs Modal credentials
    fns = {n.name: n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef)}
    assert [a.arg for a in fns["fetch"].args.args] == ["url", "folder", "name", "allow_pickle", "h3"]
    assert [a.arg for a in fns["download"].args.args] == ["ticket", "url", "folder", "name"]  # nor a way to ask for a pickle
    assert "headers=" not in source and "SAFE_MODEL_TYPES" in ast.get_source_segment(source, fns["_pull"])
    assert config.SAFE_MODEL_TYPES == (".safetensors", ".gguf")


class _Server:
    """A local HTTP server answering every GET with `status` and `headers`, recording the requests' headers."""

    def __init__(self, status, headers):
        import http.server
        import threading
        seen = self.seen = []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                seen.append(dict(self.headers))
                self.send_response(status)
                for k, v in headers.items():
                    self.send_header(k, v)
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, *args):
                pass
        self.httpd = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.httpd.server_port}/"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.httpd.shutdown()


def test_an_answer_is_read_without_following_it():
    with _Server(302, {"Location": "https://cdn.example/signed"}) as s:
        assert links._ask(s.url, "secret") == (302, "text/plain", "https://cdn.example/signed")
        assert len(s.seen) == 1 and s.seen[0]["Authorization"] == "Bearer secret"
        links._ask(s.url, None)
        assert "Authorization" not in s.seen[1]


@pytest.mark.parametrize("location", ["//evil.example/x", "https://huggingface.co@evil.example/x",
                                      "https://evil.example\\@huggingface.co/x"])
def test_a_hostile_redirect_never_gets_the_token(location):
    seen = []

    def ask(url, token):
        seen.append((url, token))
        return _to(location) if len(seen) == 1 else SERVED
    with mock.patch.object(links, "_ask", ask):
        url = links.signed_url(FILE, "secret", HF)
    assert [u for u, t in seen if t] == [FILE] and not links.trusted(url, HF)


def test_sync_sh_hands_curl_the_token_as_a_header_it_can_read():
    import shutil
    import subprocess
    if not shutil.which("curl"):
        pytest.skip("no curl")
    script = (Path(__file__).parents[1] / "tools" / "sync.sh").read_text()
    helpers = re.search(r"^bearer\(\).*?^}\n", script, re.S | re.M).group(0)
    with _Server(200, {}) as s:
        for token, expect in (("secret", "Bearer secret"), ("", None)):
            run = subprocess.run(["/bin/bash", "-c", f'set -e\n{helpers}\ncurl_with "$1" -sS --fail -o /dev/null "$2"',
                                  "sh", token, s.url], capture_output=True, text=True)
            assert run.returncode == 0, run.stderr
            assert s.seen[-1].get("Authorization") == expect


def _sync(tmp_path, *args):
    """tools/sync.sh with `uv` and `modal` replaced by scripts that write down what they were called with."""
    import os
    import subprocess
    import sys
    log = tmp_path / "calls"
    for name, body in {"uv": f'if [[ "$*" == *"config.h3_name"* || "$*" == *"import config as c"* ]]; then shift 2; exec "{sys.executable}" "$@"; fi\n', "modal": "", "curl": ""}.items():
        f = tmp_path / name
        f.write_text(f'#!/bin/bash\n{body}echo "{name} $*" >> "{log}"\n')
        f.chmod(0o755)
    env = {**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}", "MODAL": str(tmp_path / "modal"), "CIVITAI_TOKEN": "t", "HF_TOKEN": ""}
    r = subprocess.run(["bash", str(Path(__file__).parents[1] / "tools" / "sync.sh"), *args], capture_output=True, text=True, env=env)
    return r.returncode, log.read_text() if log.exists() else ""


def test_sync_sh_names_and_places_a_file_made_for_h3(tmp_path):
    mine = tmp_path / "walk.safetensors"
    mine.write_bytes(b"x")
    assert _sync(tmp_path, "lora", str(mine), "--h3")[1].rstrip().endswith("extra/loras/minimax_h3_walk.safetensors")
    assert _sync(tmp_path, "lora", str(mine))[1].rstrip().endswith("extra/loras/walk.safetensors")
    assert _sync(tmp_path, "civitai", "123", "--h3", "diffusion_models")[1].rstrip().endswith("123 diffusion_models --auth CIVITAI_TOKEN --h3")
    assert _sync(tmp_path, "hf", "a/b", "c.safetensors")[1].rstrip().endswith("c.safetensors loras")
    (tmp_path / "calls").unlink()
    for args in (["lora", str(mine), "vae"], ["civitai", "123", "checkpoints"], ["hf", "a/b", "c.safetensors", "vae"],
                 ["civitai", "123", "vae", "--local"], ["hf", "a/b", "c.safetensors", "vae", "--local"]):
        code, calls = _sync(tmp_path, *args, "--h3")
        assert code == 1 and not calls, args


def _on_modal(tmp_path, chunks=(b"x",), length=None, book=None):
    """comfy_modal/fetch.py's functions with the volume in `tmp_path` and a site that answers with `chunks`; importing it
    needs Modal credentials."""
    import ast
    import contextlib
    import time
    import types
    from urllib.parse import unquote, urlparse
    fns = [n for n in ast.parse((Path(__file__).parents[1] / "comfy_modal" / "fetch.py").read_text()).body if isinstance(n, ast.FunctionDef)]
    for fn in fns:
        fn.decorator_list = []
    ticks = iter(range(0, 10**6, 10))  # every look at the clock is 10 s later
    space = {"re": re, "Path": Path, "unquote": unquote, "urlparse": urlparse, "FOLDER": re.compile("."), "CHUNK": 1, "contextlib": contextlib,
             "time": mock.Mock(wraps=time, time=lambda: next(ticks)), "volumes": mock.Mock(),
             "modal": types.SimpleNamespace(Dict=types.SimpleNamespace(from_name=lambda *a, **k: book)),
             "config": mock.Mock(wraps=config, CACHE_DIR=str(tmp_path), CONTAINER_ENV=config.CONTAINER_ENV, SAFE_MODEL_TYPES=config.SAFE_MODEL_TYPES)}
    exec(compile(ast.Module(fns, []), "fetch.py", "exec"), space)
    answer = mock.MagicMock(headers={"content-disposition": 'attachment; filename="walk.safetensors"', "content-length": length}, iter_content=lambda n: iter(chunks))
    answer.__enter__.return_value = answer
    answer.__exit__.return_value = False
    fake = types.SimpleNamespace(get=lambda *a, **k: answer, RequestException=type("RequestException", (OSError,), {"response": None}))
    return space, mock.patch.dict(sys.modules, requests=fake), tmp_path / config.CONTAINER_ENV["COMFY_EXTRA_MODELS"] / "loras"


def test_a_download_on_modal_is_named_for_h3_when_asked(tmp_path):
    space, web, folder = _on_modal(tmp_path)
    with web:
        for h3, name in ((True, "minimax_h3_walk.safetensors"), (False, "walk.safetensors")):
            assert list(space["fetch"]("https://x/y", "loras", h3=h3))[-1] == f"done {name} 1"
            assert (folder / name).read_bytes() == b"x"


class _Book(dict):
    """A Modal Dict, struck of its ticket at the `lasts`th look at it: just after, and so before what is then written."""
    lasts = 99

    def get(self, key, default=None):
        found = super().get(key, default)
        self.lasts -= 1
        if not self.lasts:
            self.pop("t", None)
        return found

    def put(self, key, value):
        self[key] = dict(value)  # and nothing returned that says whether it was new


def test_the_studios_download_says_how_far_it_is_and_leaves_no_half_file(tmp_path):
    def run(chunks, length, lasts=99):
        book = _Book(t={"name": "a.safetensors"})
        book.lasts = lasts
        space, web, folder = _on_modal(tmp_path, chunks, length, book)
        with web:
            space["download"]("t", "https://x/y?sig=secret", "loras", "a.safetensors")
        return dict.get(book, "t/progress"), sorted(f.name for f in folder.iterdir()), space["volumes"].models.commit.called
    def broken():
        yield b"a"
        raise sys.modules["requests"].RequestException("Max retries exceeded with url: /y?sig=secret")
    entry, files, committed = run([b"a"], 3)
    assert entry["state"] == "failed" and "1 of 3 bytes" in entry["error"] and not files and not committed
    entry, files, _ = run(broken(), 3)
    assert entry["state"] == "failed" and "secret" not in str(entry) and "connection broke" in entry["error"] and not files
    for lasts in range(1, 6):  # cancelled at every step, up to the one before it is put in place
        entry, files, committed = run([b"a", b"b", b"c"], 3, lasts=lasts)
        assert (entry is None and not files and not committed) or lasts == 5, lasts
    entry, files, committed = run([b"a", b"b", b"c"], 3)
    assert (entry["state"], entry["done"], entry["total"]) == ("done", 3, 3) and files == ["a.safetensors"] and committed


@pytest.mark.parametrize("flag, sent", [(["--h3"], {"h3": True}), ([], {})])
def test_fetch_py_says_when_a_file_is_for_h3(flag, sent):
    import runpy
    fn = mock.Mock(remote_gen=mock.Mock(return_value=["done x 1"]))
    with mock.patch.object(sys, "argv", ["fetch.py", "https://x/y", "loras", *flag]), mock.patch("modal.Function.from_name", return_value=fn):
        runpy.run_path(tool.__file__, run_name="__main__")
    assert fn.remote_gen.call_args.kwargs == sent
