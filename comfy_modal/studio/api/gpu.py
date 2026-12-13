"""The GPU: the worker's heartbeat (a Modal Dict it writes every 20 s), this month's spend, stop-after and the controls."""
import asyncio
import logging
import time

import modal
from fastapi import APIRouter, HTTPException

from ... import config
from . import job, static

_waking = {"until": 0.0}
billing = {"at": 0.0, "data": None}
_background: set[asyncio.Task] = set()  # asyncio keeps only weak references to tasks
_stop_after = {"on": False, "turn": 0}  # stop the worker once no job is left; on is set by the latest request that says
# turn counts job starts and ends: a stop scheduled at one quiet moment gives way to any later work

router = APIRouter()


def _background_task(coro, what: str):
    task = asyncio.get_running_loop().create_task(coro)
    _background.add(task)
    task.add_done_callback(lambda t: (_background.discard(t), t.cancelled() or t.exception() and logging.error("studio: %s failed: %r", what, t.exception())))


def job_started(body: dict):
    """A job of the queue started: what its request says about stop-after is the latest word."""
    _stop_after["turn"] += 1
    if "stop_after" in body:
        _stop_after["on"] = bool(body["stop_after"])


def job_ended(queued: bool):
    if queued:  # a preview is a look ahead of the work: it does not count as the queue's last job...
        _stop_after["turn"] += 1
    if _stop_after["on"] and not job.running():  # ...but one that outlives the queue still lets the stop happen
        _background_task(_stop_when_idle(_stop_after["turn"]), "stopping the GPU after the queue")


async def _stop_when_idle(turn: int):
    await asyncio.sleep(config.STUDIO_STOP_GRACE_SECONDS)
    if turn != _stop_after["turn"] or not _stop_after["on"] or job.running():
        return  # later work came (its own end schedules the stop), or it was switched off
    state = (await _status())["state"]
    if turn != _stop_after["turn"] or job.running():
        return  # a render arrived while the state was read
    if state == "warm":
        _stop_after["on"] = False
        await job.worker().stop.remote.aio()
    elif state == "cold":
        _stop_after["on"] = False  # nothing to stop; a stop call would boot a worker
    else:  # busy with the GUI's work, or booting: look again after another grace period
        _background_task(_stop_when_idle(turn), "stopping the GPU after the queue")


async def _credits():
    """This month's spend from Modal's billing API, cached: it moves hourly at best."""
    if time.time() - billing["at"] > 600:
        billing["at"] = time.time()
        try:
            s = await asyncio.wait_for(modal.Workspace.from_context().billing.summary.aio(), 10)
            used = -float(s.adjustments.get("Credits", 0))
            billing["data"] = {"used": round(used, 2), "left": round(max(0.0, config.MONTHLY_CREDITS - used), 2),
                               "monthly": config.MONTHLY_CREDITS}
        except Exception:
            billing["at"] -= 540  # try again in a minute rather than ten
            logging.exception("studio: could not read the billing summary")
    return billing["data"]


async def _status():
    d = modal.Dict.from_name(config.CONTAINER_ENV["COMFY_STATE_DICT"], create_if_missing=True)
    try:
        w = await d.get.aio(config.DEPLOY_ID) or {}
    except Exception:
        logging.exception("studio: could not read the worker state")
        w = {}
    now = time.time()
    fresh = bool(w) and now - w.get("beat", 0) < 60 and w.get("state") in ("starting", "warm")
    running = sum(1 for j in job.jobs.values() if not j.ended)
    if running or (fresh and w.get("busy")):
        state = "busy"
    elif fresh:
        state = w["state"]
    elif now < _waking["until"]:
        state = "starting"
    else:
        state = "cold"
    rate = w.get("rate", float(config.CONTAINER_ENV["COMFY_GPU_RATE"])) if fresh else float(config.CONTAINER_ENV["COMFY_GPU_RATE"])
    idle_limit = w.get("idle_limit", config.WORKER_IDLE_SECONDS)
    return {
        "state": state, "booted": fresh and w["state"] == "warm", "running": running, "gpu": w.get("gpu") if fresh else config.GPUS[0], "rate_per_hour": rate,
        "idles_in": max(0, int(idle_limit - (now - w.get("last_input", now)))) if state == "warm" else None,
        "session_cost": round((now - w["since"]) / 3600 * rate, 3) if fresh else 0,
        "credits": await _credits(),
        "stop_after": _stop_after["on"],
    }


@router.get("/api/gpu")
async def gpu():
    return {**await _status(), "build": static.build()}


async def _ping():
    _waking["until"] = time.time() + 180  # until the worker's own heartbeat says starting
    try:
        await job.worker().ping.remote.aio(None)  # None leaves a keep-warm deadline the GUI set alone
    except Exception:
        logging.exception("studio: ping failed")
    finally:
        _waking["until"] = 0


@router.post("/api/gpu/stop-after")
async def stop_after(on: bool = False):
    """The toggle in the render list. Off cancels a pending stop; on applies to the queue in progress, if any."""
    _stop_after["on"] = on and job.running()
    return await _status()


@router.post("/api/gpu/wake")
async def wake():
    asyncio.get_running_loop().create_task(_ping())
    await asyncio.sleep(0)  # let the task mark the worker as starting before the status is read
    return await _status()


@router.post("/api/gpu/stop")
async def stop(force: bool = False):
    """force ends whatever runs: the studio's jobs fail as stopped, and the worker exits mid-render."""
    st = await _status()
    if st["state"] in ("busy", "starting") and not force:
        raise HTTPException(409, "a render is running or the GPU is booting; wait or cancel first")
    if force and st["state"] != "cold":  # a forced call on a cold worker would boot one just to exit it
        for j in [j for j in job.jobs.values() if not j.ended]:
            j.cancelled = True
            if j.task:
                j.task.cancel()
            j.end("failed", {"message": "the GPU was force-stopped"})
        # A booting worker takes the call once it is up, so it is not waited for here.
        _background_task(job.worker().stop.remote.aio(force=True), "force stop")
    elif st["state"] == "warm":
        await job.worker().stop.remote.aio()  # the container exits; nothing is billed after that
    _waking["until"] = 0
    _stop_after["on"] = False
    return {**st, "state": "cold", "idles_in": None, "running": 0, "stop_after": False}
