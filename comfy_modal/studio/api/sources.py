"""What a link to Civitai or Hugging Face leads to: the model's name, what it was made for, and its files the studio can
load. Both sites are asked through their public API, at addresses made here from the ids in the link and never at the link."""
import re
from pathlib import PurePosixPath
from urllib.parse import parse_qs, quote, unquote, urlparse

from ... import config, links

CIVITAI, HUGGING_FACE = "civitai", "huggingface"  # as the app names them (domain/looks/download.ts)
_TOKENS = {CIVITAI: "CIVITAI_TOKEN", HUGGING_FACE: "HF_TOKEN"}  # as config.TOKEN_HOSTS does
KINDS = {"lora": "loras", "checkpoint": "diffusion_models"}  # and the volume's folder of each
_CIVITAI_KINDS = {"LORA": "lora", "LoCon": "lora", "DoRA": "lora", "Checkpoint": "checkpoint", "UNet": "checkpoint"}
_WEIGHTS = ("Model", "Pruned Model", "Diffusion Model", "UNet", "Enhancement LoRA")  # Civitai's file types that are the model itself
_PARTS = re.compile(r"(^|/)(vae|text_encoders?|clip|clip_vision|detection)/|-\d{5}-of-\d{5}\.", re.I)  # of a repo, not the model


def family(base: str) -> str | None:
    """The studio's family for what a model was made for, as the sites write it: "Krea 2 Turbo", "ZImageBase", "MiniMax H3".
    None for one it does not run, H3's image model among them."""
    if re.search(r"krea[\s_-]*2", base, re.I):
        return "krea2"
    if re.search(r"z[\s_-]*image", base, re.I):
        return "zimage"
    return "h3" if config.is_h3(base) and not re.search(r"h3[\s_-]*image", base, re.I) else None


def hosts(where: str) -> set[str]:
    return links.hosts(_TOKENS[where])


def site(link: str) -> str:
    """Which site a link is of, by its host."""
    link = whole(link)
    host = (urlparse(link).hostname or "").removeprefix("www.")
    if re.fullmatch(r"civitai\.(com|red|green)", host):
        return CIVITAI  # one catalog under three names: the ids are the same, and only civitai.com is asked
    if host in ("huggingface.co", "hf.co") or re.fullmatch(r"[\w.-]+/[\w.-]+", link):
        return HUGGING_FACE
    raise links.LinkError("paste a link to a model on civitai.com or huggingface.co")


def whole(link: str) -> str:
    """A link as an address bar shows it, with its https://."""
    return re.sub(r"^(?=(www\.)?(civitai\.\w+|huggingface\.co|hf\.co)/)", "https://", link.strip())


def find(link: str, token: str | None) -> dict:
    link = whole(link)
    return _civitai(link, token) if site(link) == CIVITAI else _hugging_face(link, token)


def _civitai(link: str, token: str | None) -> dict:
    u, allowed = urlparse(link), hosts(CIVITAI)
    api = "https://civitai.com/api/v1"
    asked = parse_qs(u.query)
    version = re.search(r"/(?:download/models|model-versions)/(\d+)", u.path)
    version = version.group(1) if version else re.sub(r"\D", "", asked.get("modelVersionId", [""])[0])
    if not version:
        page = re.search(r"/models/(\d+)", u.path)
        if not page:
            raise links.LinkError("there is no model in that link: open its page and copy the address")
        versions = links.read_json(f"{api}/models/{page.group(1)}", token, allowed).get("modelVersions") or []
        if not versions:
            raise links.LinkError("that model has nothing published")
        version = versions[0]["id"]  # the newest comes first
    v = links.read_json(f"{api}/model-versions/{version}", token, allowed)
    model, base = v.get("model") or {}, str(v.get("baseModel") or "")
    kind = _CIVITAI_KINDS.get(model.get("type"))
    if not kind:
        raise links.LinkError(f"that is a {model.get('type') or 'thing'}, and the studio takes LoRAs and checkpoints")
    files = [_file(f["name"], int(float(f.get("sizeKB") or 0) * 1024), f"https://civitai.com/api/download/models/{version}?fileId={int(f['id'])}", kind)
             for f in v.get("files") or [] if f.get("type") in _WEIGHTS]
    return _found(f"{model.get('name', '')} · {v.get('name', '')}".strip(" ·"), base, files, [str(w) for w in v.get("trainedWords") or []])


def _hugging_face(link: str, token: str | None) -> dict:
    path = urlparse(link).path if "://" in link else link
    parts = [unquote(p) for p in path.strip("/").split("/")]  # split first: a revision may have a slash of its own, as %2F
    if len(parts) < 2 or parts[0] in ("datasets", "spaces"):
        raise links.LinkError("there is no model in that link: open its page and copy the address")
    owner, repo, *rest = parts
    revision, inside = (rest[1], "/".join(rest[2:])) if len(rest) > 1 and rest[0] in ("blob", "resolve", "tree") else ("main", "")
    where, at = quote(f"{owner}/{repo}"), quote(revision, safe="")
    listed = links.read_json(f"https://huggingface.co/api/models/{where}/tree/{at}?recursive=true", token, hosts(HUGGING_FACE))
    files = [_file(f["path"], int(f.get("size") or 0), f"https://huggingface.co/{where}/resolve/{at}/{quote(f['path'])}",
                   "lora" if "lora" in f"{repo}/{f['path']}".lower() else "checkpoint")
             for f in listed if f.get("type") == "file" and not _PARTS.search(f["path"])
             and (not inside or f["path"] == inside or f["path"].startswith(f"{inside}/"))]
    return _found(f"{owner}/{repo}", repo if family(repo) else "", files, [])


def _file(path: str, size: int, url: str, kind: str) -> dict:
    # a checkpoint of any family the studio runs is several GB, so a small file listed with one is a LoRA for it; but
    # quantized it can be small, and no LoRA is a .gguf
    small = size < 3 * 2**30 and not path.lower().endswith(".gguf")
    return {"name": PurePosixPath(path).name, "size": size, "url": url, "kind": "lora" if small else "checkpoint" if path.lower().endswith(".gguf") else kind}


def _found(title: str, base: str, files: list[dict], triggers: list[str]) -> dict:
    """`family` is each file's own: a repo that says nothing of itself can hold LoRAs for several."""
    files = [{**f, "family": family(base or f["name"])} for f in files if f["name"].lower().endswith(config.SAFE_MODEL_TYPES)]
    if not files:
        raise links.LinkError(f"there is no {' or '.join(config.SAFE_MODEL_TYPES)} file of a model there")
    return {"title": title, "base": base, "files": files, "triggers": triggers}
