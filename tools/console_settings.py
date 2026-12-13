"""What the console keeps between runs, in the git-ignored .env: the download tokens and the sync folder."""
import os
import tempfile
from pathlib import Path

import questionary
from rich.table import Table

from console_term import REPO, ask, out

ENV_FILE = REPO / ".env"  # git-ignored; tokens live here so they survive between shells


TOKENS = {
    "CIVITAI_TOKEN": "civitai.com/user/account > API Keys",
    "HF_TOKEN": "huggingface.co/settings/tokens (only needed for gated repos)",
}


DEFAULT_SYNC_DIR = "~/comfy-renders"  # tools/sync.sh has the same default


SHELL_SYNC_DIR = os.environ.get("SYNC_DIR")  # read before load_env, which never overrides it


def load_env():
    """Read .env into the environment. A real environment variable always wins."""
    if not ENV_FILE.exists():
        return
    for line in ENV_FILE.read_text().splitlines():
        key, _, value = line.partition("=")
        if key.strip() and not os.environ.get(key.strip()):
            os.environ[key.strip()] = value.strip()


def save_env(values: dict):
    """Rewrite .env with these keys, dropping the ones set to empty.

    Written through a temp file that is owner-only from the moment it exists, then renamed over
    the target. Writing first and calling chmod after would leave the tokens world-readable for
    the time in between, and would lose them entirely if the write failed halfway."""
    current = {}
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text().splitlines():
            key, _, value = line.partition("=")
            if key.strip():
                current[key.strip()] = value.strip()
    current.update(values)
    data = "".join(f"{k}={v}\n" for k, v in sorted(current.items()) if v)
    fd, tmp = tempfile.mkstemp(dir=str(REPO), prefix=".env.")  # mkstemp creates it 0600
    try:
        os.write(fd, data.encode())
    finally:
        os.close(fd)
    os.replace(tmp, ENV_FILE)


def tokens():
    t = Table("token", "status", "where to get one", title=f"tokens in {ENV_FILE.name}")
    for name, where in TOKENS.items():
        value = os.environ.get(name, "")
        t.add_row(name, f"set ({value[:4]}...{value[-2:]})" if value else "not set", where)
    out.print(t)
    name = ask(questionary.select("Set which token?", choices=[*TOKENS, "back"]))
    if name != "back":
        tokens_set(name)


def tokens_set(name: str):
    out.print(f"[dim]{TOKENS[name]}[/]")
    value = ask(questionary.password(f"{name} (empty clears it):")).strip()
    save_env({name: value})
    if value:
        os.environ[name] = value
        out.print(f"[green]{name} saved to {ENV_FILE.name}[/]; tools/sync.sh reads it too")
    else:
        os.environ.pop(name, None)
        out.print(f"{name} cleared")


def sync_dir() -> Path:
    return Path(os.path.expanduser(os.environ.get("SYNC_DIR") or DEFAULT_SYNC_DIR))


def sync_dir_problem(path: Path) -> str | None:
    """None when renders can be written there, else why not."""
    parts = path.parts
    # realpath: the boot disk is a symlink to /. ismount: a leftover folder under /Volumes is not the drive.
    if len(parts) > 2 and parts[1] == "Volumes" and not os.path.ismount(os.path.realpath(Path("/", "Volumes", parts[2]))):
        return f"the drive '{parts[2]}' is not mounted"
    if not path.exists():
        return "it does not exist"
    if not path.is_dir():
        return "it is not a folder"
    try:  # a real write: os.access says yes to a read-only FAT stick
        tempfile.TemporaryFile(dir=path).close()
    except OSError as e:
        return f"it is not writable ({e.strerror})"
    return None


def ensure_sync_dir() -> bool:
    """Wait for the sync folder to be usable, so a drive can be plugged in without leaving the console."""
    while problem := sync_dir_problem(sync_dir()):
        out.print(f"[yellow]sync folder {sync_dir()}: {problem}[/]")
        what = ask(questionary.select("Sync folder", choices=[
            "check again (plug the drive in first)", "choose another folder", "cancel",
        ]))
        if what == "cancel":
            return False
        if what.startswith("choose"):
            sync_dir_set()
    return True


def sync_dir_set():
    current = os.environ.get("SYNC_DIR") or DEFAULT_SYNC_DIR
    raw = ask(questionary.path("Sync folder (renders land in <folder>/output):", default=current, only_directories=True)).strip()
    path = Path(os.path.abspath(os.path.expanduser(raw or DEFAULT_SYNC_DIR)))
    problem = sync_dir_problem(path)
    if problem == "it does not exist" and path.parent.is_dir():
        if not ask(questionary.confirm(f"{path} does not exist. Create it?", default=True)):
            return
        try:
            path.mkdir()
        except OSError as e:
            out.print(f"[red]could not create {path}: {e.strerror}[/]; not saved")
            return
        problem = sync_dir_problem(path)
    if problem:
        out.print(f"[red]{path}: {problem}[/]; not saved")
        return
    save_env({"SYNC_DIR": str(path)})
    os.environ["SYNC_DIR"] = str(path)
    out.print(f"[green]sync folder set to {path}[/], saved to {ENV_FILE.name}; tools/sync.sh reads it too")
    if SHELL_SYNC_DIR and os.path.abspath(os.path.expanduser(SHELL_SYNC_DIR)) != str(path):
        out.print(f"[dim]SYNC_DIR={SHELL_SYNC_DIR} is exported in your shell and wins over {ENV_FILE.name} in new shells[/]")
