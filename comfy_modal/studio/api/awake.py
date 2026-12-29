"""Keeps this container up while jobs run. Modal stops one that got no request for its scaledown_window, and a job is a
task here, not a request: with the phone locked, a queue longer than the window would be lost with its finished clips."""
import asyncio
import functools
import logging
import urllib.request

import modal

from ... import config
from . import job

_holding: set[asyncio.Task] = set()  # the one task, while there is one: asyncio keeps only weak references


@functools.cache
def url() -> str:
    return modal.Function.from_name(config.APP_NAME, "studio").get_web_url()


def _ask():
    with urllib.request.urlopen(url(), timeout=30) as r:  # the app's own page: no key needed, nothing changed
        r.read()


async def _hold():
    while True:
        await asyncio.sleep(config.STUDIO_AWAKE_SECONDS)
        if not job.running():
            return
        try:
            await asyncio.to_thread(_ask)
        except Exception:
            logging.exception("studio: could not ask itself to stay up")  # tried again next time


def hold():
    """Called with every job: starts asking if nothing does yet, until no job is left."""
    if all(t.done() for t in _holding):
        task = asyncio.create_task(_hold())
        _holding.add(task)
        task.add_done_callback(_holding.discard)
