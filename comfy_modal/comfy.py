"""Start a ComfyUI process in a container and wait until it answers."""
import asyncio
import os
import socket
import subprocess
import time
from pathlib import Path

from . import config


def wait_for_port(port: int, timeout: float):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                return
        except OSError:
            time.sleep(0.5)
    raise TimeoutError(f"ComfyUI did not open port {port} within {timeout}s")


def launch(port: int, extra_args: tuple = ()):
    for d in ("output", "input", "temp"):
        Path(config.IO_DIR, d).mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "comfy", "launch", "--background", "--",
            "--listen", "0.0.0.0", "--port", str(port),
            "--output-directory", f"{config.IO_DIR}/output",
            "--input-directory", f"{config.IO_DIR}/input",
            "--temp-directory", f"{config.IO_DIR}/temp",  # previews: written by the worker, served by the UI
            *extra_args,
        ],
        check=True,
        env={k: v for k, v in os.environ.items() if k != config.TRANSPORT_PRIVATE_ENV},  # Worker.start holds it; ComfyUI never does
    )
    wait_for_port(port, timeout=300)


def log_file(port: int) -> Path:
    """comfy-cli writes the server log here in background mode."""
    return Path(config.COMFY_DIR, "user", f"comfyui_{port}.log")


async def frames(ws, quiet: float):
    """A ComfyUI websocket's messages until it closes, with None whenever `quiet` seconds pass without one."""
    import aiohttp

    while True:
        try:
            m = await ws.receive(timeout=quiet)
        except asyncio.TimeoutError:
            yield None
            continue
        if m.type in (aiohttp.WSMsgType.CLOSE, aiohttp.WSMsgType.CLOSING, aiohttp.WSMsgType.CLOSED):
            return
        yield m


async def pending(session, base: str) -> list[str]:
    """The prompts waiting in ComfyUI's queue behind the one it runs."""
    async with session.get(f"{base}/queue") as r:
        return [item[1] for item in (await r.json())["queue_pending"]]
