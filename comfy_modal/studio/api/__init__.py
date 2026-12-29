"""The studio's HTTP API. Imported inside the studio container only, where FastAPI is installed.

A render is a job: POST /api/generate starts it as a task in this container and returns its id,
and GET /api/jobs/<id>/events streams what happens as server-sent events. The task does not
depend on the stream, so a phone that locks its screen mid-render reconnects (EventSource sends
Last-Event-ID) and gets the rest, image included. The last event is done or failed (not "error",
which EventSource reserves for its own connection errors). The phone deletes the job once it has
stored the image; otherwise it is dropped STUDIO_JOB_TTL seconds after it ended. Nothing is
written to disk.

Every image this container sees is sealed (seal.py): the phone uploads ciphertext, the worker opens it, and the
image and previews come back sealed. This container holds no key that opens them.

The modules, lowest first: job (the jobs in memory and the worker handle), gate (sign-in, origin and body limits),
images (sealed images sent once, the request body with them in place), inputs (checks of what a request asks for),
static (the built app), gpu (the worker's state, stop-after and the GPU controls), awake (this container
kept up while jobs run), runner (a job's run on the worker
and its event stream), then renders, video and looks (the routes that start jobs), and downloads (models onto the
volume), which asks sources what a link leads to.
"""
from fastapi import FastAPI

from . import downloads, gate, gpu, images, looks, renders, runner, static, video

api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
api.middleware("http")(gate.gate)
api.exception_handler(Exception)(gate.crashed)
for module in (gate, images, renders, video, looks, runner, gpu, downloads):
    api.include_router(module.router)
static.mount(api)  # last: it answers every path no route took
