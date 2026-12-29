"""A job's run: its prompt sent to the worker, the worker's messages turned into the job's events, and the routes that
stream, cancel and forget a job."""
import asyncio
import base64
import json
import logging
import struct
import time

import modal
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from ... import config, seal
from .. import graph
from . import awake, gpu, job

STREAM_SECONDS = 100  # Modal ends any HTTP response at 150 s; ending it first lets EventSource resume cleanly
PREVIEW = 1  # ComfyUI's binary frame: event type PREVIEW_IMAGE, then the format
FORMATS = {1: "preview", 2: "image", 3: "video", 4: "text"}  # a JPEG preview, the PNG, a clip's MP4 or a text (comfy_nodes/studio_*)
# What a node's own errors say to the person: of a sealed run the worker passes on their names alone (Worker.run)
KNOWN = {"BlackPicture": "sharpening gave a black clip on this GPU, so it was not kept: try again, or only smoother",
         "OutOfMemoryError": "the GPU ran out of memory: try again, or something smaller"}
RETRY_SECONDS = 3  # before the one retry on a fresh container
_dispatch = asyncio.Lock()  # Worker.run calls start in submission order, as in gpu_relay

router = APIRouter()


def _unavailable(e) -> bool:
    """A worker from an older deploy, or a lost Modal connection: worth one retry on a fresh container."""
    return "WorkerUnavailable" in (type(e).__name__ + str(e)) or isinstance(e, modal.exception.ConnectionError)


async def _next(j: job.Job, gen):
    try:
        return await asyncio.wait_for(anext(gen, None), config.WORKER_TIMEOUT_SECONDS)
    except asyncio.TimeoutError:
        try:
            await job.worker().interrupt.remote.aio(j.id)  # best effort: the worker may be wedged
        except Exception:
            logging.exception("studio: could not interrupt job %s after the timeout", j.id)
        raise TimeoutError(f"the GPU worker sent nothing for {config.WORKER_TIMEOUT_SECONDS} s")


async def _stream(j: job.Job, payload: dict):
    gen = job.worker().run.remote_gen.aio(payload)
    try:
        async with _dispatch:  # the worker yields nothing before its own POST /prompt returned
            j.sent = True
            msg = await _next(j, gen)
            if j.cancelled:  # a cancel during the cold boot found nothing to interrupt
                await job.worker().interrupt.remote.aio(j.id)
            while msg and msg[0] == "queued":  # held until it runs, so at most one more waits in a Worker call, whose
                msg = await _next(j, gen)  # timeout (WORKER_CALL_TIMEOUT) counts the waiting too
        while True:
            if not _handle(j, msg):
                return
            msg = await _next(j, gen)
    finally:
        await gen.aclose()


def _handle(j: job.Job, msg) -> bool:
    """Turn one worker message into job events; False once the job has ended."""
    if msg is None:
        j.end("failed", {"message": "the GPU worker stopped before the image was done"})
        return False
    kind, data = msg
    if kind == "bytes":
        event, fmt = struct.unpack(">II", data[:8])
        if event == PREVIEW and fmt in FORMATS:
            j.emit(FORMATS[fmt], base64.b64encode(data[8:]).decode())
    elif kind == "json":
        d = data.get("data") or {}
        if data["type"] == "executing":
            j.began = j.began or time.time()
        if data["type"] == "executing" and d.get("node") in j.stages:
            j.emit("stage", j.stages[d["node"]])
        elif data["type"] == "progress" and d.get("node") in j.counted:
            j.emit("progress", {"value": d["value"], "max": d["max"]})
        elif data["type"] == seal.SCORE_MESSAGE:  # rebuilt by the worker: the number alone
            j.emit("score", d.get("score"))
        elif data["type"] == "execution_success":
            j.end("done", {"seconds": round(time.time() - (j.began or j.started), 1)})
        elif data["type"] == "execution_interrupted":
            j.end("failed", {"message": "cancelled"})
        elif data["type"] == "execution_error":
            why = d.get("exception_message") or "the render failed"
            j.end("failed", {"message": next((said for name, said in KNOWN.items() if name in why), why)})
    return not j.ended


async def _run(j: job.Job, prompt: dict, key: str, queued: bool = True):
    j.stages = graph.stages(prompt)
    j.counted = graph.counted(prompt)
    payload = {"prompt": prompt, "prompt_id": j.id, "deploy_id": config.DEPLOY_ID, "io": False, "key": key}  # see Worker.run
    try:
        for attempt in (1, 2):
            try:
                return await _stream(j, payload)
            except Exception as e:
                if attempt == 2 or not _unavailable(e) or len(j.events) > 1:
                    raise
                if j.cancelled:
                    return j.end("failed", {"message": "cancelled"})
                j.sent = False  # it waits for a turn again, and a cancel ends it here
                logging.warning("studio: worker unavailable (%r), retrying once", e)
                await asyncio.sleep(RETRY_SECONDS)
    except Exception as e:
        logging.exception("studio: job %s failed", j.id)
        j.end("failed", {"message": f"GPU worker: {e}"})
    finally:
        gpu.job_ended(queued)


def start(body: dict, params: dict, prompt: dict, queued: bool = True) -> dict:
    """A new job for `prompt`, run as a task; `queued` is False for a look ahead of an edit, which runs outside
    stop-after."""
    if job.purge() > config.STUDIO_JOB_MEMORY_MB * 2**20:  # what is left no phone has collected yet: it is not dropped
        raise HTTPException(503, "the studio is holding finished images no phone has collected; open the app to fetch them, then try again")
    if sum(not j.ended for j in job.jobs.values()) >= config.STUDIO_MAX_JOBS:
        raise HTTPException(429, f"{config.STUDIO_MAX_JOBS} jobs are running or queued already; wait for some to finish")
    j = job.Job(params)
    job.jobs[j.id] = j
    j.emit("queued", {**params, "started": j.started})  # replayed on every reconnect
    if queued:
        gpu.job_started(body)
    j.task = asyncio.create_task(_run(j, prompt, body["key"]["key"], queued))
    awake.hold()
    return {"id": j.id, **params}


@router.get("/api/jobs/{job_id}/events")
async def events(job_id: str, request: Request):
    j = job.find(job_id)
    try:
        first = int(request.headers.get("last-event-id", -1)) + 1
    except ValueError:
        first = 0

    async def stream():
        yield "retry: 1000\n\n"
        i, deadline = first, time.time() + STREAM_SECONDS
        while time.time() < deadline:
            changed = j.changed
            while i < len(j.events):
                name, data = j.events[i]
                if data is not None or name != "preview":  # a preview a later one replaced
                    yield f"id: {i}\nevent: {name}\ndata: {json.dumps(data)}\n\n"
                i += 1
            if j.ended:
                j.delivered = True
                return
            try:
                await asyncio.wait_for(changed.wait(), 15)
            except asyncio.TimeoutError:
                yield ": keepalive\n\n"

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@router.post("/api/jobs/{job_id}/cancel")
async def cancel(job_id: str):
    j = job.find(job_id)
    if j.ended:
        return {"ok": True}
    j.cancelled = True
    if j.sent:
        await job.worker().interrupt.remote.aio(j.id)
    else:  # still waiting here for the jobs ahead: the worker knows nothing of it
        if j.task:
            j.task.cancel()
        j.end("failed", {"message": "cancelled"})
    return {"ok": True}


@router.delete("/api/jobs/{job_id}")
async def forget(job_id: str):
    j = job.jobs.pop(job_id, None)
    if j and not j.ended and j.task:
        j.task.cancel()
        j.end("failed", {"message": "cancelled"})  # ends any other open stream on this job
        await job.worker().interrupt.remote.aio(j.id)
    return {"ok": True}
