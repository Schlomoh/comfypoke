"""Refresh tests/object_info.json: the definitions of every node class the studio's graphs use, read from the
deployed GUI's ComfyUI (the same node packs as the worker; no GPU needed). Run after adding a node type or a pack.

    uv run tools/object_info_snapshot.py [--url https://...]
"""
import argparse
import base64
import json
import sys
import urllib.request

from render import REPO, config, default_url

sys.path.insert(0, str(REPO))
from tests.samples import samples  # noqa: E402

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--url", default=None)
url = (ap.parse_args().url or default_url()).rstrip("/")
key = (REPO / config.ACCESS_KEY_FILE).read_text().strip()
req = urllib.request.Request(f"{url}/api/object_info", headers={"Authorization": "Basic " + base64.b64encode(f"comfypoke:{key}".encode()).decode()})
with urllib.request.urlopen(req, timeout=300) as r:
    info = json.load(r)
used = sorted({n["class_type"] for g in samples().values() for n in g.values()})
missing = [c for c in used if c not in info]
FILES = (".safetensors", ".gguf", ".pt", ".pth", ".bin", ".ckpt", ".onnx")


def no_files(spec):
    """An input's spec with its choices emptied when they are files: a loader lists what is on the volume, the person's
    own LoRAs and models included, and this file is committed to a public repo. The tests never check a file name."""
    if isinstance(spec, list) and spec and isinstance(spec[0], list) and any(str(o).endswith(FILES) for o in spec[0]):
        return [[], *spec[1:]]
    if isinstance(spec, list) and len(spec) > 1 and isinstance(spec[1], dict) and any(str(o).endswith(FILES) for o in spec[1].get("options", [])):
        return [spec[0], {**spec[1], "options": []}, *spec[2:]]
    return spec


def public(node: dict) -> dict:
    inputs = {sect: {name: no_files(spec) for name, spec in fields.items()} for sect, fields in node["input"].items()}
    return {"input": inputs, "output": node["output"], "output_name": node["output_name"]}


keep = {c: public(info[c]) for c in used if c in info}
(REPO / "tests" / "object_info.json").write_text(json.dumps(keep, indent=1, sort_keys=True) + "\n")
print(f"wrote {len(keep)} node classes to tests/object_info.json")
if missing:
    sys.exit(f"the running ComfyUI does not know {missing}: deploy its node pack, then run this again")
