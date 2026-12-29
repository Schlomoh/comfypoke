"""Sign-in and what every request passes: a token derived from the GUI's key, kept in an httpOnly cookie; this origin
only for anything that changes state; bodies read up to a cap; the security headers on every answer.

Every *.modal.run host is the same site as this one (modal.run is not on the Public Suffix List), so SameSite=Strict
still sends the cookie with a request another Modal app's page forges. Anything that can change state must come from
this origin, and JSON must be sent as JSON: a text/plain body needs no CORS preflight, and request.json() would parse
it all the same.
"""
import hashlib
import hmac
import json
import logging
import math
import os
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from ... import config

KEY = os.environ.get("COMFY_ACCESS_KEY", "")
TOKEN = hmac.new(KEY.encode(), b"studio-v1", hashlib.sha256).hexdigest()  # the cookie: opens the studio, not the GUI
COOKIE = "__Host-studio_key"  # __Host-: no other *.modal.run host can plant or shadow it
OLD_COOKIE = "studio_key"  # held the raw key before the rename; cleared at the next sign-in
COOKIE_DAYS = 90
MAX_BODY = config.STUDIO_MAX_BODY_MB * 2**20

# Script from this origin only, nothing sent anywhere else, never framed. fetch() of a data: URL turns a mask's base64
# into a Blob (features/edit/mask.ts); style-src keeps 'unsafe-inline' for the style attributes React writes.
HEADERS = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; "
                               "connect-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; "
                               "form-action 'self'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Strict-Transport-Security": "max-age=31536000",
}

router = APIRouter()


def cross_origin(request: Request) -> bool:
    """Not a GET from anywhere, nor a request from a page on this origin. Browsers send Origin on every POST and
    DELETE; without one, Sec-Fetch-Site must say same-origin. A client sending neither is not a browser, so it cannot
    be riding the owner's cookie."""
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return False
    origin = request.headers.get("origin")
    if origin is None:
        return request.headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none")
    return urlsplit(origin).netloc != request.headers.get("host")


def _too_long(request: Request, cap: int) -> bool:
    try:
        return int(request.headers.get("content-length", 0)) > cap
    except ValueError:
        return True


async def read(request: Request, cap: int) -> bytes:
    """The body, refused with a 413 as soon as it passes `cap`: this one container must not buffer whatever it is sent."""
    if _too_long(request, cap):
        raise HTTPException(413, f"the body is over {cap} bytes")
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > cap:
            raise HTTPException(413, f"the body is over {cap} bytes")
    return bytes(data)


def _whole(text: str) -> int:
    n = int(text)
    if abs(n) > 2**64:  # past every field, and past what a float can hold
        raise ValueError("a number is out of range")
    return n


def _real(text: str) -> float:
    n = float(text)  # also NaN and Infinity, which json would take
    if not math.isfinite(n):
        raise ValueError("a number is out of range")
    return n


async def json_body(request: Request, cap: int = MAX_BODY) -> dict:
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "send the body as application/json")
    try:
        body = json.loads(await read(request, cap), parse_int=_whole, parse_float=_real, parse_constant=_real)
        json.dumps(body, ensure_ascii=False).encode()  # half a character pair ("\\ud800"): no answer could repeat it
    except (ValueError, RecursionError):  # RecursionError: nested past Python's limit
        raise HTTPException(400, "the body is not JSON")
    if not isinstance(body, dict):
        raise HTTPException(400, "the body must be a JSON object")
    return body


async def gate(request: Request, call_next):
    """The HTTP middleware (installed in __init__)."""
    api_call = request.url.path.startswith("/api/")
    if cross_origin(request):
        resp = JSONResponse({"error": "cross-origin request refused"}, status_code=403)
    elif api_call and not KEY:  # fails closed: the deploy refuses an empty .access_key, and this keeps it so
        resp = JSONResponse({"error": "this deployment has no access key"}, status_code=503)
    elif api_call and _too_long(request, MAX_BODY):
        resp = JSONResponse({"error": "the body is too large"}, status_code=413)
    elif (api_call and request.url.path != "/api/login"
          and not hmac.compare_digest(request.cookies.get(COOKIE, "").encode(), TOKEN.encode())):
        resp = JSONResponse({"error": "locked"}, status_code=401)
    else:
        resp = await call_next(request)
    if OLD_COOKIE in request.cookies:  # it held the raw key: cleared on whatever answers a phone that still sends it
        resp.delete_cookie(OLD_COOKIE)
    resp.headers.update(HEADERS)
    return resp


async def crashed(request: Request, e: Exception):
    """A route that raised: Starlette answers it outside the middleware, so it gets the headers here."""
    logging.exception("studio: %s %s failed", request.method, request.url.path, exc_info=e)
    return JSONResponse({"error": "the studio failed; see its log"}, status_code=500, headers=HEADERS)


@router.post("/api/login")
async def login(request: Request):
    body = await json_body(request, 4096)
    if not hmac.compare_digest(str(body.get("key", "")).encode(), KEY.encode()):
        return JSONResponse({"error": "That key is not right."}, status_code=401)
    resp = JSONResponse({"ok": True})
    resp.set_cookie(COOKIE, TOKEN, max_age=COOKIE_DAYS * 86400, path="/", httponly=True, secure=True, samesite="strict")
    return resp
