"""The repo's shape, held where review alone did not hold it: no Python module grows past MAX_LINES (studio_api.py
reached 1047 before it was split; the studio's TypeScript has its own cap in oxlint), and the studio's src/domain keeps
its modules in subject folders, with only what every subject uses at the top."""
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAX_LINES = 400
DOMAIN_TOP = {"format", "parse", "password", "view"}  # used by every subject; anything else goes in a subject's folder


def tracked(pattern: str) -> list[Path]:
    out = subprocess.run(["git", "ls-files", pattern], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return [ROOT / p for p in out.split()]


def test_no_python_module_is_too_long():
    long = {str(p.relative_to(ROOT)): n for p in tracked("*.py") if (n := len(p.read_text().splitlines())) > MAX_LINES}
    assert not long, f"split these by concern, as comfy_modal/studio/api/ was: {long}"


def test_the_studio_domain_is_grouped_by_subject():
    top = {p.name.split(".")[0] for p in (ROOT / "studio" / "src" / "domain").iterdir() if p.is_file()}
    assert top <= DOMAIN_TOP, f"put these in a subject folder of src/domain (AGENTS.md): {sorted(top - DOMAIN_TOP)}"
