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
from tests.samples import FILES, samples  # noqa: E402

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--url", default=None)
url = (ap.parse_args().url or default_url()).rstrip("/")
key = (REPO / config.ACCESS_KEY_FILE).read_text().strip()
req = urllib.request.Request(f"{url}/api/object_info", headers={"Authorization": "Basic " + base64.b64encode(f"comfypoke:{key}".encode()).decode()})
with urllib.request.urlopen(req, timeout=300) as r:
    info = json.load(r)
used = sorted({n["class_type"] for g in samples().values() for n in g.values()})
missing = [c for c in used if c not in info]
def is_file(x) -> bool:
    return isinstance(x, str) and x.lower().endswith(FILES)


def no_files(x):
    """`x` with every file taken out, wherever it sits in a spec: a list holding one (a loader's choices, which are what
    is on the volume, the owner's own LoRAs and models included) is emptied, a lone one (a default) blanked. This file
    is committed to a public repo, and the tests never check a file name."""
    if isinstance(x, list):
        return [] if any(is_file(v) for v in x) else [no_files(v) for v in x]
    if isinstance(x, dict):
        return {k: no_files(v) for k, v in x.items()}
    return "" if is_file(x) else x


def public(node: dict) -> dict:
    inputs = {sect: {name: no_files(spec) for name, spec in fields.items()} for sect, fields in node["input"].items()}
    return {"input": inputs, "output": node["output"], "output_name": node["output_name"]}


keep = {c: public(info[c]) for c in used if c in info}
(REPO / "tests" / "object_info.json").write_text(json.dumps(keep, indent=1, sort_keys=True) + "\n")
print(f"wrote {len(keep)} node classes to tests/object_info.json")
if missing:
    sys.exit(f"the running ComfyUI does not know {missing}: deploy its node pack, then run this again")
