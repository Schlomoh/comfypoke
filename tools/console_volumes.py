"""The volumes from the console: hand-uploaded models (list, add, remove) and a browser for any volume's files."""
import json
import os
import subprocess
import sys
from pathlib import Path

import questionary
from rich.table import Table

from comfy_modal import config
from console_settings import TOKENS, tokens_set
from console_term import MODAL, REPO, SYNC, ask, capture, human_size, out, run
from render import volume_names

MODEL_FOLDERS = ["loras", "diffusion_models", "vae", "text_encoders", "upscale_models", "controlnet"]


def pick_folder() -> str:
    return ask(questionary.select("Models folder", choices=MODEL_FOLDERS, default="loras"))


def made_for(folder: str) -> list[str]:
    """The flag that lists a file in the studio's Video mode. Only for the two folders it reads clips' files from."""
    if folder not in ("loras", "diffusion_models"):
        return []
    return ["--h3"] if ask(questionary.confirm("Made for MiniMax H3 (clips in the studio's Video mode)?", default=False)) else []


def models_on_volume() -> list[tuple[str, str, str]]:
    """(folder, file name, size) for every file under extra/ on the models volume."""
    root = config.CONTAINER_ENV["COMFY_EXTRA_MODELS"]
    found = []
    top = subprocess.run([MODAL, "volume", "ls", config.VOLUME_MODELS, root, "--json"], capture_output=True, text=True)
    for d in json.loads(top.stdout) if top.returncode == 0 else []:  # a fresh volume has no extra/ yet
        if d["type"] != "dir":
            continue
        for f in json.loads(capture([MODAL, "volume", "ls", config.VOLUME_MODELS, d["filename"], "--json"])):
            if f["type"] == "file":
                found.append((Path(d["filename"]).name, Path(f["filename"]).name, human_size(f["size"])))
    return found


def status_models():
    files = models_on_volume()
    if not files:
        out.print(f"no hand-uploaded models on {config.VOLUME_MODELS} (Models > add)")
        return
    t = Table("folder", "file", "size", "for", title=f"hand-uploaded models on {config.VOLUME_MODELS}")
    for folder, name, size in files:
        t.add_row(folder, name, size, "clips (H3)" if config.is_h3(name) else "")
    out.print(t)


def models():
    what = ask(questionary.select("Models", choices=[
        "list what is on the volume", "add from a local file", "add from Civitai", "add from Hugging Face", "remove one",
    ]))
    if what.startswith("list"):
        status_models()
    elif what.startswith("add from a local"):
        path = os.path.expanduser(ask(questionary.path("Model file:")))
        if not os.path.isfile(path):
            out.print(f"[red]not a file: {path}[/]")
            return
        folder = pick_folder()
        run([SYNC, "lora", path, folder, *made_for(folder)])
    elif what.startswith("add from Civitai"):
        if not os.environ.get("CIVITAI_TOKEN"):
            out.print(f"[yellow]CIVITAI_TOKEN is not set.[/] {TOKENS['CIVITAI_TOKEN']}")
            if not ask(questionary.confirm("Set it now?", default=True)):
                return
            tokens_set("CIVITAI_TOKEN")
            if not os.environ.get("CIVITAI_TOKEN"):
                return
        ref = ask(questionary.text("Civitai model page URL, download URL or version id:"))
        folder = pick_folder()
        run([SYNC, "civitai", ref, folder, *made_for(folder)])
    elif what.startswith("add from Hugging"):
        repo = ask(questionary.text("Repo (owner/name):"))
        path = ask(questionary.text("Path in repo (e.g. my_lora.safetensors):"))
        folder = pick_folder()
        run([SYNC, "hf", repo, path, folder, *made_for(folder)])  # HF_TOKEN only matters for gated repos; sync.sh picks it up
    else:
        files = models_on_volume()
        if not files:
            out.print("nothing to remove")
            return
        root = config.CONTAINER_ENV["COMFY_EXTRA_MODELS"]
        target = ask(questionary.select("Remove which file?", choices=[f"{root}/{folder}/{name}" for folder, name, _ in files]))
        if ask(questionary.confirm(f"Delete {target} from {config.VOLUME_MODELS}? This cannot be undone.", default=False)):
            run([MODAL, "volume", "rm", config.VOLUME_MODELS, target])


def pick_volume(prompt: str, exclude: str = "") -> str:
    """Every volume in the workspace, not just this deployment's three, so files can move
    between separate comfypoke setups. Ours are listed first and labelled."""
    names = [n for n in volume_names() if n != exclude]
    if not names:
        out.print("[red]no volumes found[/] (is `modal profile current` the right workspace?)")
        return ""
    mine = {config.VOLUME_IO: "renders, previews, uploads",
            config.VOLUME_MODELS: "hand-uploaded models under extra/",
            config.VOLUME_DATA: "saved workflows and settings"}
    ordered = [n for n in names if n in mine] + [n for n in names if n not in mine]
    labels = [f"{n}  ({mine[n]})" if n in mine else n for n in ordered]
    return ordered[labels.index(ask(questionary.select(prompt, choices=labels)))]


def volume_entries(vol: str, path: str) -> list[dict]:
    r = subprocess.run([MODAL, "volume", "ls", vol, path, "--json"], cwd=REPO, capture_output=True, text=True)
    return json.loads(r.stdout) if r.returncode == 0 and r.stdout.strip() else []


def files():
    """Browse any volume and act on a file or a whole folder without downloading it."""
    vol = pick_volume("Browse which volume?")
    if not vol:
        return
    path = "/"
    while True:
        entries = sorted(volume_entries(vol, path), key=lambda e: (e["type"] != "dir", e["filename"]))
        rows = [f"{'[dir] ' if e['type'] == 'dir' else '[file]'} {Path(e['filename']).name}"
                + ("" if e["type"] == "dir" else f"  ({human_size(e['size'])})") for e in entries]
        extras = ([".. up"] if path != "/" else [])
        tail = ([f"* act on this whole folder ({Path(path).name})"] if path != "/" else []) + ["done"]
        if not entries:
            out.print(f"{vol}:/{path.strip('/')} is empty")
            if path == "/":
                return
        picked = ask(questionary.select(f"{vol}:/{path.strip('/')}", choices=extras + rows + tail))
        if picked == "done":
            return
        if picked == ".. up":
            parent = str(Path(path).parent)
            path = "/" if parent in (".", "/") else parent
            continue
        if picked.startswith("* act on this whole folder"):
            if file_action(vol, path, is_dir=True):  # the folder may be gone now
                path = "/"
            continue
        e = entries[(extras + rows).index(picked) - len(extras)]
        if e["type"] == "dir":
            what = ask(questionary.select(Path(e["filename"]).name, choices=["open it", "act on the whole folder", "back"]))
            if what == "open it":
                path = e["filename"]
            elif what.startswith("act on"):
                file_action(vol, e["filename"], is_dir=True)
            continue
        file_action(vol, e["filename"], is_dir=False)


def file_action(vol: str, path: str, is_dir: bool) -> bool:
    """Returns True when the thing is no longer where it was, so the caller can back out."""
    name = Path(path).name
    what_it_is = "folder" if is_dir else "file"
    choices = [f"copy this {what_it_is} elsewhere on {vol}", f"move it elsewhere on {vol}",
               "send it to another volume", "delete it", "back"]
    if not is_dir and vol == config.VOLUME_IO and not path.startswith("input/"):
        choices.insert(0, "copy to input/ (use it in a workflow)")
    what = ask(questionary.select(f"{what_it_is}: {path}", choices=choices))
    if what == "back":
        return False
    if what.startswith("copy to input/"):
        run([SYNC, "cp", vol, path, f"input/{name}"])
    elif what == "delete it":
        if is_dir:  # show what is in there first: a folder may hold files you never put there
            run([SYNC, "ls", vol, path, "-r"])
            if not ask(questionary.confirm(f"Delete the folder {vol}:/{path} and everything listed above? "
                                           "Modal has no undelete.", default=False)):
                return False
            return run([SYNC, "rm", vol, path, "-r"]) == 0
        if not ask(questionary.confirm(f"Delete {vol}:/{path}? This cannot be undone.", default=False)):
            return False
        return run([SYNC, "rm", vol, path]) == 0
    elif what.startswith("send it"):
        target = pick_volume("Send it to which volume?", exclude=vol)
        if not target:
            return False
        dst = ask(questionary.text(f"Path on {target}:", default=path))
        move = ask(questionary.confirm(f"Delete it from {vol} afterwards (move rather than copy)?", default=False))
        code = run([sys.executable, "tools/transfer.py", vol, path, target, dst] + (["--move"] if move else []))
        return move and code == 0
    else:
        dst = ask(questionary.text("Destination path on this volume:", default=path))
        if dst == path:
            out.print("same path, nothing to do")
            return False
        move = what.startswith("move")
        return run([SYNC, "mv" if move else "cp", vol, path, dst]) == 0 and move
    return False
