"""The console's plumbing: run a command where it can be seen, ask without a stack trace on Ctrl-C."""
import json
import re
import shlex
import subprocess
import sys
from pathlib import Path

from rich.console import Console

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
sys.path.insert(0, str(REPO / "tools"))
from comfy_modal import config  # noqa: E402
from render import MODAL  # noqa: E402

SYNC = str(REPO / "tools" / "sync.sh")
out = Console()


# tqdm draws its bar by overwriting one line with a carriage return. Modal relays a build's
# output as whole lines instead, so the same bar arrives as hundreds of them and a deploy buries
# the console. Same bar, put back on one line.
PROGRESS_BAR = re.compile(r"^\s*\d+(\.\d+)?%\|")


def run(cmd: list[str], timeout: float | None = None, collapse_progress: bool = False) -> int:
    """Print the command, stream its output, return the exit code.

    collapse_progress pipes the output so relayed tqdm bars can be redrawn in place. It is off by
    default because piping also takes the child's terminal away, and the ones that show a download
    (tools/sync.sh) go quiet when they cannot see one."""
    out.print(f"[bold cyan]$ {shlex.join(cmd)}[/]")
    if not collapse_progress:
        try:
            code = subprocess.run(cmd, cwd=REPO, timeout=timeout).returncode
        except subprocess.TimeoutExpired:
            out.print(f"[dim]stopped after {timeout:.0f} s[/]")
            return 0
    else:
        proc = subprocess.Popen(cmd, cwd=REPO, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
        drawing = False
        for line in proc.stdout:
            line = line.rstrip("\n")
            if PROGRESS_BAR.match(line):
                print(f"\r\x1b[2K{line}", end="", flush=True)
                drawing = True
                continue
            if drawing:
                print()
                drawing = False
            print(line, flush=True)
        if drawing:
            print()
        code = proc.wait()
    if code:
        out.print(f"[red]exit {code}[/]")
    return code


def capture(cmd: list[str]) -> str:
    return subprocess.run(cmd, cwd=REPO, capture_output=True, text=True, check=True).stdout


def ask(question):
    """questionary returns None on Ctrl-C; turn that into 'back to the menu'."""
    answer = question.ask()
    if answer is None:
        raise KeyboardInterrupt
    return answer


def containers() -> list[dict]:
    return [c for c in json.loads(capture([MODAL, "container", "list", "--json"])) if c["app_name"] == config.APP_NAME]


def human_size(size) -> str:
    """`modal volume ls --json` gave a formatted string before modal 1.6 and gives bytes since."""
    if isinstance(size, str):
        return size
    for unit in ("B", "KiB", "MiB", "GiB"):
        if size < 1024:
            return f"{size} B" if unit == "B" else f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} TiB"
