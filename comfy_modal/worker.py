"""GPU side: a headless ComfyUI. Prompts arrive from the UI's gpu_relay node;
ComfyUI's websocket messages, its log lines and the final history entry are
streamed back as (kind, payload) tuples."""
import asyncio
import json
import logging
import os
import subprocess
import threading
import time
from pathlib import Path

import modal

from . import comfy, config, seal, volumes
from .app import app

TERMINAL = ("execution_success", "execution_error", "execution_interrupted")
# A keyed (studio) run passes back only what the studio reads (studio/api/runner.py, _handle): "executed" carries a node's UI
# output, and custom nodes can send messages of their own, either of which could carry an opened image.
SEALED_MESSAGES = ("executing", "progress", *TERMINAL)
BASE = f"http://127.0.0.1:{config.WORKER_PORT}"


class WorkerUnavailable(RuntimeError):
    """ComfyUI in this container does not answer (a stale container after a deploy)."""


def _error(pid, text, kind):
    return ("json", {"type": "execution_error", "data": {
        "prompt_id": pid, "node_id": None, "node_type": None, "executed": [],
        "exception_message": text, "exception_type": kind, "traceback": [],
        "current_inputs": {}, "current_outputs": {}}})


@app.cls(
    gpu=config.GPUS,
    max_containers=1,
    volumes={config.CACHE_DIR: volumes.models, config.IO_DIR: volumes.io},
    secrets=[modal.Secret.from_dict(config.container_env(**{config.TRANSPORT_PRIVATE_ENV: seal.deploy_keys()[0]}))],
    scaledown_window=config.WORKER_IDLE_SECONDS,
    timeout=config.WORKER_CALL_TIMEOUT,
    # No memory/GPU snapshot: the detached ComfyUI process did not survive
    # checkpoint/restore reliably. A plain boot costs ~30 s once per session.
)
@modal.concurrent(max_inputs=8)
class Worker:
    @modal.enter()
    def start(self):
        self.state = modal.Dict.from_name(config.CONTAINER_ENV["COMFY_STATE_DICT"], create_if_missing=True)
        self.since = time.time()
        self.busy = 0
        self.last_input = self.since
        self.keep_until = 0.0  # the GUI's keep-warm deadline, sent with each ping
        name = subprocess.run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"], capture_output=True, text=True).stdout
        # "NVIDIA A100-SXM4-40GB" -> "A100-40GB": the first known type whose family is in the device name
        self.gpu = next((g for g in [*config.GPUS, *config.GPU_RATES_PER_HOUR] if g.split("-")[0] in name), name.strip())
        self.idle_limit = config.FALLBACK_IDLE_SECONDS if self.gpu in config.GPUS[1:] else config.WORKER_IDLE_SECONDS
        self._beat("starting")
        self._wake = threading.Event()  # set by run() for an immediate beat: the Dict write blocks, so it stays off the event loop
        threading.Thread(target=self._heartbeat, daemon=True).start()
        # ComfyUI defaults --preview-method to none, which is why a render showed nothing until it
        # was finished. "auto" resolves to Latent2RGB: a rough colour read straight off the latent,
        # no model to download. Not TAESD: for Krea 2 that path wants lighttaew2_1 in vae_approx,
        # and with that file present it writes into the latent it is only supposed to read, so the
        # picture itself comes out wrong (Comfy-Org/ComfyUI#13366, fix open in #13383, not in 0.37).
        # The private key the studio's image keys arrive wrapped for. Taken out of the environment before ComfyUI starts,
        # so ComfyUI and the node packs do not inherit it; comfy.launch leaves it out as well.
        private = os.environ.pop(config.TRANSPORT_PRIVATE_ENV, "")
        self.transport = seal.load_private(private) if private else None
        comfy.launch(config.WORKER_PORT, extra_args=("--preview-method", "auto"))
        self.log = open(comfy.log_file(config.WORKER_PORT))
        self.log.seek(0, 2)
        self.log_owner = None  # prompt_id of the one run that tails the log (overlapping runs would duplicate lines)
        self.dequeued = set()  # prompt_ids that interrupt() removed from ComfyUI's pending queue
        self.heard = time.time()  # ComfyUI's last message to any run: long ago while one runs, it is wedged (comfy.held_up)
        self.sealed_active = 0  # keyed runs in progress: while any is, ComfyUI's log goes to no run (log_lines)
        self._beat("warm")

    # --- heartbeat for the GUI's GPU badge (gpu_relay reads the Dict) ---------------------------------------
    def _beat(self, state=None):
        if state:
            self.state_name = state
        try:
            self.state[config.DEPLOY_ID] = {"state": self.state_name, "since": self.since, "beat": time.time(),
                                    "busy": self.busy, "last_input": self.last_input, "deploy_id": config.DEPLOY_ID,
                                    "gpu": self.gpu, "rate": config.GPU_RATES_PER_HOUR.get(self.gpu, 0),
                                    "idle_limit": self.idle_limit}
        except Exception:
            pass  # the badge is informational; never let it break a render

    def _heartbeat(self):
        while True:
            self._wake.wait(20)
            self._wake.clear()
            if self._idled_out():
                try:
                    self._stop()
                    return
                except Exception:  # keep beating; Modal's own scaledown_window still ends the container
                    logging.exception("could not stop an idle fallback worker")
            self._beat()

    def _idled_out(self):
        """Modal's scaledown_window is per class, so a worker on a pricier fallback GPU ends itself."""
        now = time.time()
        return (self.idle_limit < config.WORKER_IDLE_SECONDS and self.state_name == "warm" and not self.busy
                and now - self.last_input > self.idle_limit and now > self.keep_until)

    def _stop(self):
        import modal.experimental

        modal.experimental.stop_fetching_inputs()
        self._beat("stopping")

    @modal.exit()
    def stopped(self):
        self._beat("stopped")

    @modal.method()
    def ping(self, keep_until: float | None = 0.0):
        """A trivial input: wakes a cold worker or resets the idle window of a warm one. None
        (the studio) leaves the GUI's keep-warm deadline as it is."""
        self.last_input = time.time()
        if keep_until is not None:
            self.keep_until = keep_until
        self._beat()
        return config.DEPLOY_ID

    @modal.method()
    def stop(self, force: bool = False):
        """Stop taking inputs; the container exits once running jobs finish (the next call boots a fresh one).
        force exits now, mid-render: for a job that will not end, and billing that should."""
        self._stop()
        if force:
            # a moment's delay so this call returns; then nothing that is running gets to finish
            threading.Timer(1, os._exit, (0,)).start()

    def log_lines(self, pid):
        if self.sealed_active:  # the log does not say whose line it is: one about a keyed run must not reach a GUI run
            self.log.read()
            return []
        if self.log_owner is None:
            self.log_owner = pid
        if self.log_owner != pid:
            return []
        return [line.rstrip("\n") for line in self.log.readlines()]

    @modal.method()
    async def run(self, payload: dict):
        import aiohttp

        if payload.get("deploy_id") != config.DEPLOY_ID:
            raise WorkerUnavailable("stale deploy")  # this container predates the UI's deploy; the relay retries once
        pid = payload["prompt_id"]
        cid = f"relay-{pid}"
        payload = {**payload, "client_id": cid}
        # The studio's graphs read nothing from /io and save over the websocket, so it sends io=False. A
        # reload swaps the mount under any run already in progress: a second run's mkdir failed with
        # "Operation not permitted", and running streams stalled for up to a minute while it happened.
        io = payload.pop("io", True)
        # The studio's runs carry a wrapped key: their images arrive sealed and leave sealed, and nothing that could
        # hold an opened image (the history's copy of the prompt, an error's inputs or received values, the log)
        # is passed back (seal.py).
        key = payload.pop("key", None)
        if key is not None:
            try:
                if self.transport is None:
                    raise seal.SealError("this worker has no transport key")
                key = seal.unwrap(self.transport, key)
                payload["prompt"] = seal.open_prompt(key, payload["prompt"])
            except seal.SealError as e:
                yield _error(pid, str(e), "SealError")
                return
        self.busy += 1
        self.sealed_active += key is not None
        self._wake.set()
        terminal_seen = False
        closed = "no message"
        try:
            if io:
                await volumes.io.reload.aio()  # pick up images the UI uploaded for this prompt
                for d in ("output", "input", "temp"):
                    Path(config.IO_DIR, d).mkdir(exist_ok=True)  # tools/sync.sh clear empties them; an older clear removed them
                inputs = [n["inputs"]["image"] for n in payload["prompt"].values() if n.get("class_type") == "LoadImage"]
                if any(not Path(config.IO_DIR, "input", f).exists() for f in inputs):
                    await asyncio.sleep(2)  # the UI's commit can lag a moment behind the upload
                    await volumes.io.reload.aio()
            try:
                await asyncio.to_thread(comfy.wait_for_port, config.WORKER_PORT, 120)
            except TimeoutError as e:
                raise WorkerUnavailable(str(e)) from e
            async with aiohttp.ClientSession() as s:
                if key and (stray := seal.unlisted(payload["prompt"])):
                    yield _error(pid, f"a sealed run may only use the studio's node classes, not {', '.join(stray)}", "SealError")
                    return
                if key and (why := seal.score_shape(payload["prompt"])):
                    yield _error(pid, why, "SealError")
                    return
                # aiohttp caps a message at 4 MB by default; an upscaled PNG arrives as one binary frame larger than that
                async with s.ws_connect(f"{BASE}/ws?clientId={cid}", max_msg_size=0) as ws:
                    async with s.get(f"{BASE}/object_info/LoraLoaderModelOnly"):
                        pass  # the extra_models node links new hand-uploaded files on this request
                    async with s.post(f"{BASE}/prompt", json=payload) as r:
                        res = await r.json()
                        if r.status != 200:
                            errors, error = res.get("node_errors", {}), res.get("error", res)
                            if key:  # messages and details can quote received values, which can be the opened image
                                errors = {n: [x.get("type") for x in e.get("errors", [])] for n, e in errors.items()}
                                error = error.get("type") if isinstance(error, dict) else "invalid prompt"
                            yield _error(pid, json.dumps(error) + "\n" + json.dumps(errors), "ValidationError")
                            return
                    async for m in comfy.frames(ws, config.QUEUE_BEAT_SECONDS, lambda: comfy.held_up(s, BASE, pid, self.heard)):
                        if m is None:  # waiting behind a long job must not read as a wedged worker (WORKER_TIMEOUT_SECONDS)
                            yield ("queued", None)
                            continue
                        self.heard = time.time()
                        if m.type == aiohttp.WSMsgType.BINARY:
                            yield ("bytes", seal.seal_frame(key, m.data) if key else m.data)
                            continue
                        if m.type != aiohttp.WSMsgType.TEXT:
                            closed = f"{m.type.name}: {ws.exception() or m.data}"
                            break
                        msg = json.loads(m.data)
                        d = msg.get("data") or {}
                        lines = self.log_lines(pid)
                        if lines and not key:
                            yield ("log", lines)
                        if pid in self.dequeued:  # the dequeue's status message wakes us; ComfyUI sends nothing else for it
                            self.dequeued.discard(pid)
                            yield ("json", {"type": "execution_interrupted", "data": {"prompt_id": pid, "node_id": None, "node_type": None, "executed": []}})
                            terminal_seen = True
                            break
                        if d.get("prompt_id") not in (None, pid):
                            continue
                        if msg["type"] == seal.SCORE_MESSAGE:
                            msg = seal.score_message(pid, d)
                        elif key and msg["type"] not in SEALED_MESSAGES:
                            continue
                        if msg["type"] == "status":
                            d.pop("sid", None)  # the browser would adopt the worker's socket id as its own
                        if key and msg["type"] == "execution_error":  # a failing node's inputs, or its error text, can be the opened image
                            d.update(current_inputs={}, current_outputs={}, traceback=[],
                                     exception_message=f"{d.get('node_type') or 'a node'} failed: {d.get('exception_type') or 'error'}")
                        if msg["type"] == "executed" and io:
                            await volumes.io.commit.aio()  # make the new files visible to the UI container
                        yield ("json", msg)
                        if msg["type"] in TERMINAL and d.get("prompt_id") == pid:
                            terminal_seen = True
                            break
                if io:
                    await volumes.io.commit.aio()
                hist = {}
                if terminal_seen and not key:
                    async with s.get(f"{BASE}/history/{pid}") as r:
                        hist = await r.json()
                if key:  # ComfyUI's history keeps the prompt it ran: for a keyed run, the opened images
                    async with s.post(f"{BASE}/history", json={"delete": [pid]}):
                        pass
            lines = self.log_lines(pid)
            if lines and not key:
                yield ("log", lines)
            if not terminal_seen:
                yield _error(pid, f"worker websocket closed before the prompt finished ({closed})", "GPUWorkerError")
            elif pid in hist:
                yield ("history", hist[pid])
        finally:
            if self.log_owner == pid:
                self.log_owner = None
            self.busy -= 1
            self.sealed_active -= key is not None
            self.last_input = time.time()
            self._wake.set()

    @modal.method()
    async def interrupt(self, prompt_id: str | None = None):
        """One prompt: dequeued if pending, interrupted if running. No id: interrupt whatever runs."""
        import aiohttp

        async with aiohttp.ClientSession() as s:
            if prompt_id:
                if prompt_id in await comfy.pending(s, BASE):
                    self.dequeued.add(prompt_id)
                    async with s.post(f"{BASE}/queue", json={"delete": [prompt_id]}):
                        pass
                    return
            async with s.post(f"{BASE}/interrupt", json={"prompt_id": prompt_id} if prompt_id else {}):
                pass
