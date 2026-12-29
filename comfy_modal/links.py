"""Where a model file really is: Civitai and Hugging Face answer a download link with a redirect to a signed, short-lived
URL for that one file. That URL is what Modal downloads from (fetch.py), so the token goes no further than here.

The token is sent as a header, only to its own host (config.TOKEN_HOSTS) over https, and only where it is needed: past the
first request a URL is tried without it first, as Civitai signs URLs on a subdomain of its own (b2.civitai.com) too.
Standard library only: tools/fetch.py runs this on the laptop, the studio (studio/api/downloads.py) in its container."""
import http.client
import json
import urllib.error
import urllib.request
from urllib.parse import urljoin, urlparse

from . import config


class LinkError(ValueError):
    """A link that leads to no file, with the reason in words; never with the token in it."""


def hosts(token_name: str, extra: str = "") -> set[str]:
    """The hosts a token may go to, with `extra`'s, a list separated by commas or spaces."""
    return set(config.TOKEN_HOSTS.get(token_name, ())) | {h.strip().lower() for h in extra.replace(" ", ",").split(",") if h.strip()}


def trusted(url: str, allowed: set[str]) -> bool:
    u = urlparse(url)
    host = (u.hostname or "").lower()
    return (u.scheme == "https" and u.username is None and u.password is None
            and any(host == h or host.endswith("." + h) for h in allowed))


class _Stop(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None  # a 3xx comes back as an HTTPError, with its Location


def _ask(url: str, token: str | None) -> tuple[int, str, str]:
    """What `url` answers: the status, the content type and where it redirects to. The body is not read."""
    request = urllib.request.Request(url, headers={"User-Agent": "model-fetch", **({"Authorization": f"Bearer {token}"} if token else {})})
    try:
        with urllib.request.build_opener(_Stop).open(request, timeout=60) as r:
            return r.status, r.headers.get_content_type(), ""
    except urllib.error.HTTPError as e:
        with e:
            return e.code, e.headers.get_content_type(), e.headers.get("Location") or ""
    except (OSError, http.client.HTTPException) as e:  # by its type only: the text can have the signed link in it
        raise LinkError(f"could not reach {urlparse(url).hostname} ({type(e).__name__})") from None


def read_json(url: str, token: str | None, allowed: set[str]):
    """What the site's API says at `url`. A renamed repo redirects; like the token, the question stays on its hosts."""
    for _ in range(5):
        if not trusted(url, allowed):
            break
        request = urllib.request.Request(url, headers={"User-Agent": "model-fetch", **({"Authorization": f"Bearer {token}"} if token else {})})
        try:
            with urllib.request.build_opener(_Stop).open(request, timeout=30) as r:
                return json.loads(r.read(32 * 2**20))
        except urllib.error.HTTPError as e:
            with e:
                if e.code in (301, 302, 303, 307, 308) and e.headers.get("Location"):
                    url = urljoin(url, e.headers["Location"])
                    continue
                if e.code in (401, 403):
                    raise LinkError("it is not there, or the site wants a token for it, or refused the one it got")
                raise LinkError("the site has nothing there" if e.code == 404 else f"the site answered HTTP {e.code}")
        except (OSError, http.client.HTTPException) as e:
            raise LinkError(f"could not reach the site ({type(e).__name__})") from None
        except ValueError:
            raise LinkError("the site's answer was not readable")
    raise LinkError("the site sent the question elsewhere")


def signed_url(url: str, token: str | None, allowed: set[str]) -> str:
    """The URL that serves the file without the token, found by following `url`'s redirects from host to host."""
    for hop in range(10):
        if urlparse(url).scheme != "https":
            raise LinkError(f"refusing a download link that is not https: {url.split('?')[0]}")
        if not trusted(url, allowed):
            return url  # nothing past the token's hosts ever sees it
        host = urlparse(url).hostname
        if hop or not token:
            status, kind, location = _ask(url, None)
            if status == 200 and kind != "text/html":
                return url
        if token and (not hop or status in (200, 401, 403)):  # 200: a web page, to sign in on
            status, kind, location = _ask(url, token)
        if status in (301, 302, 303, 307, 308) and location:
            url = urljoin(url, location)
        elif status == 200 and kind == "text/html" or status in (401, 403):
            raise LinkError(f"{host} did not hand out the file: it needs a token, the token was refused, or a licence "
                            "has to be accepted on the site first")
        elif status == 200:
            raise LinkError(f"{host} serves the file itself, to the token only, so Modal cannot fetch it: "
                            "tools/sync.sh with --local can")
        else:
            raise LinkError(f"{host} answered HTTP {status}: check the link")
    raise LinkError("too many redirects")
