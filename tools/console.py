"""Arrow-key console for the deployed app. Every action shells out to the
existing tools (tools/sync.sh, tools/render.py, tools/check.py, the modal CLI),
prints the command it runs, streams the output and returns to the menu.

    uv run tools/console.py            the menu (Ctrl-C at the menu quits, inside an action goes back)
    uv run tools/console.py --status   print the status and exit (works without a terminal)
    uv run tools/console.py --logs 20  stream app logs for 20 seconds and exit
"""
import argparse
import os
import shlex
import subprocess
import sys
import webbrowser

import questionary
from rich.table import Table

from console_settings import ensure_sync_dir, load_env, sync_dir, sync_dir_problem, sync_dir_set, tokens
from console_term import MODAL, SYNC, ask, containers, out, run
from console_volumes import files, models, status_models
from comfy_modal import config
from render import default_url

def studio_url() -> str:
    return default_url().replace(f"--{config.APP_NAME}-ui-ui.", f"--{config.APP_NAME}-studio.")


def status():
    out.print(f"UI  [link]{default_url()}[/]")
    out.print(f"Studio (phone app)  [link]{studio_url()}[/]")
    problem = sync_dir_problem(sync_dir())
    out.print(f"sync folder  {sync_dir()}  " + (f"[yellow]{problem}[/]" if problem else "[green]ok[/]"))
    running = containers()
    if running:
        t = Table("container", "started", title=f"running containers of app '{config.APP_NAME}'")
        for c in running:
            t.add_row(c["container_id"], c["start_time"])
        out.print(t)
    else:
        out.print("no running containers (the app is asleep, the first request wakes it)")
    status_models()


def open_gui():
    url = default_url()
    out.print(f"[bold cyan]$ open {url}[/]")
    out.print(f"A browser that is not signed in yet shows the login page: paste the contents of {config.ACCESS_KEY_FILE}.")
    webbrowser.open(url)


def wake():
    out.print("Runs one small Z-Image-Turbo render so the GPU worker is loaded before you start (costs cents).")
    if ask(questionary.confirm("Wake the worker now?", default=False)):
        run([sys.executable, "tools/render.py", "turbo", "a red apple on a wooden table", "--prefix", "console/wake"])


def stop():
    what = ask(questionary.select("Stop what?", choices=[
        "running containers (the app stays deployed and wakes on the next request)",
        "the whole app (modal app stop; Deploy brings it back)",
    ]))
    if what.startswith("running"):
        running = containers()
        if not running:
            out.print("nothing is running")
        for c in running:
            run([MODAL, "container", "stop", "--yes", c["container_id"]])
        return
    typed = ask(questionary.text(f"This takes the UI offline until the next deploy. Type '{config.APP_NAME}' to confirm:"))
    if typed != config.APP_NAME:
        out.print("not confirmed, nothing stopped")
        return
    if run([MODAL, "app", "stop", "--yes", config.APP_NAME]) == 0:
        out.print(f"app '{config.APP_NAME}' is offline; Deploy brings it back")


def deploy():
    # The studio endpoint serves studio/dist, so the app is built first; modal_app refuses without it.
    if run(["npm", "--prefix", "studio", "ci"]) != 0:
        return
    if run(["npm", "--prefix", "studio", "run", "build"]) != 0:
        return
    if run([MODAL, "deploy", "modal_app.py"], collapse_progress=True) != 0:
        return
    if ask(questionary.confirm("Run the acceptance check now (stops stale containers, about a minute, costs cents)?", default=True)):
        check()


def sync():
    problem = sync_dir_problem(sync_dir())
    folder = f"{sync_dir()}" + (f", {problem}" if problem else "")
    what = ask(questionary.select("Sync", choices=[f"pull renders to the sync folder ({folder})", "pull, then clear renders, previews and uploads from the volume",
                                                    "push a file or folder to input/", "push workflows/ to the UI",
                                                    "set the sync folder"]))
    if what.startswith("set the sync"):
        sync_dir_set()
    elif what.startswith("pull renders"):
        if ensure_sync_dir():
            run([SYNC, "pull"])
    elif what.startswith("pull, then clear"):
        if ensure_sync_dir() and ask(questionary.confirm("Pull to the sync folder first, then delete output/, temp/ and input/ (except KEEP_INPUTS in tools/pull.py) on the volume?", default=False)):
            run([SYNC, "clear"])
    elif what.startswith("push a file"):
        path = os.path.expanduser(ask(questionary.path("File or folder to upload:")))
        if not os.path.exists(path):
            out.print(f"[red]not found: {path}[/]")
            return
        run([SYNC, "push", path])
    else:
        run([SYNC, "workflows"])


def check():
    run([sys.executable, "tools/check.py", "--stop-stale"])  # prints its own PASS/FAIL lines


def logs(seconds: int | None = None):
    if seconds is None:
        seconds = int(ask(questionary.text("Stream logs for how many seconds?", default="30", validate=lambda v: v.isdigit() and int(v) > 0)))
    run([MODAL, "app", "logs", config.APP_NAME, "-f"], timeout=seconds)


ACTIONS = {
    "Status": status,
    "Open GUI": open_gui,
    "Wake worker": wake,
    "Stop": stop,
    "Deploy": deploy,
    "Sync": sync,
    "Files": files,
    "Models": models,
    "Tokens": tokens,
    "Check": check,
    "Logs": logs,
    "Quit": None,
}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--status", action="store_true", help="print the status and exit")
    ap.add_argument("--logs", type=int, metavar="SECONDS", help="stream app logs for this long and exit")
    a = ap.parse_args()
    load_env()
    if a.status:
        return status()
    if a.logs:
        return logs(a.logs)
    if not sys.stdin.isatty():
        sys.exit("the menu needs a terminal; use --status or --logs N for non-interactive runs")
    out.print(f"[bold]comfy console[/]  app '{config.APP_NAME}', workspace from `modal profile current`")
    while True:
        choice = questionary.select("What next?", choices=list(ACTIONS)).ask()
        if choice in (None, "Quit"):
            break
        try:
            ACTIONS[choice]()
        except KeyboardInterrupt:
            out.print("[dim]back to the menu[/]")
        except subprocess.CalledProcessError as e:
            out.print(f"[red]{shlex.join(e.cmd)} failed:[/] {e.stderr or e.stdout}")


if __name__ == "__main__":
    main()
