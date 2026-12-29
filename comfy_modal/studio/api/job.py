"""A job and the jobs this one container holds in memory, and the handle on the GPU worker they run on."""
import asyncio
import logging
import time
import uuid

import modal
from fastapi import HTTPException

from ... import config

jobs: dict[str, "Job"] = {}


def worker():
    """Called through the module (job.worker()), so tools/studio_mock.py can put a fake in its place."""
    return modal.Cls.from_name(config.APP_NAME, "Worker")()


class Job:
    def __init__(self, params: dict):
        self.id = str(uuid.uuid4())
        self.params = params
        self.events: list[tuple[str, object]] = []  # an event's index is its SSE id
        self.changed = asyncio.Event()  # replaced on every emit, so each waiter wakes once
        self.started = time.time()
        self.began = 0.0  # its first node ran: what it took counts from here, without the queue or a cold boot
        self.ended = 0.0
        self.sent = False  # its Worker call was made; before that it waits here, behind the jobs ahead
        self.cancelled = False  # asked before the worker had the prompt: interrupted once it does
        self.task: asyncio.Task | None = None
        self.stages: dict[str, str] = {}  # node id to the stage the phone shows, from the prompt (graph.stages)
        self.counted: set[str] = set()  # the samplers whose steps are the step counter (graph.COUNTED)
        self.bytes = 0  # the base64 its events hold, for STUDIO_JOB_MEMORY_MB
        self.preview = -1  # the index of its latest preview: an older one is dropped, a stream replays only the last
        self.delivered = False  # a stream has sent its last event: the phone has it, so the job may go to free memory

    def emit(self, name: str, data):
        if name == "preview":
            if self.preview >= 0:
                self.bytes -= len(self.events[self.preview][1])
                self.events[self.preview] = ("preview", None)  # its index stays, as the SSE ids count on it
            self.preview = len(self.events)
        if isinstance(data, str):
            self.bytes += len(data)
        self.events.append((name, data))
        changed, self.changed = self.changed, asyncio.Event()
        changed.set()

    def end(self, name: str, data):
        self.ended = time.time()
        self.emit(name, data)


def running() -> bool:
    return any(not j.ended for j in jobs.values())


def purge():
    now = time.time()
    for jid in [j.id for j in jobs.values() if j.ended and now - j.ended > config.STUDIO_JOB_TTL]:
        del jobs[jid]
    held = sum(j.bytes for j in jobs.values())
    for j in sorted((j for j in jobs.values() if j.delivered), key=lambda j: j.ended):  # collected, oldest first
        if held <= config.STUDIO_JOB_MEMORY_MB * 2**20:
            break
        held -= j.bytes
        del jobs[j.id]
        logging.info("studio: job %s dropped from memory after it was delivered (%d MB held)", j.id, held >> 20)
    return held


def find(job_id: str) -> Job:
    if job_id not in jobs:
        raise HTTPException(404, "no such job (it finished more than a few minutes ago, or the endpoint restarted)")
    return jobs[job_id]
