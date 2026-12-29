"""A job that waits behind a long one is not taken for a wedged worker, and the studio's container stays up while any
runs (comfy_modal/comfy.py frames, studio/api/runner.py, studio/api/awake.py)."""
import asyncio
import types
from unittest import mock

import aiohttp

from comfy_modal import comfy, config
from tests.test_studio_gate import jobs, runner

awake = runner.awake  # the one the runner calls
RUNS = ("json", {"type": "executing", "data": {"node": "1"}})
DONE = ("json", {"type": "execution_success", "data": {}})
QUEUED = ("queued", None)


def test_frames_says_when_it_is_quiet_and_goes_on():
    async def main():
        text = types.SimpleNamespace(type=aiohttp.WSMsgType.TEXT)
        closed = types.SimpleNamespace(type=aiohttp.WSMsgType.CLOSED)
        ws = types.SimpleNamespace(receive=mock.AsyncMock(side_effect=[asyncio.TimeoutError, text, asyncio.TimeoutError, text, closed]))
        assert [m async for m in comfy.frames(ws, 5)] == [None, text, None, text]
        assert ws.receive.await_args.kwargs == {"timeout": 5}
    asyncio.run(main())


def _worker(*scripts):
    """A worker whose runs, in the order they are called, each play a script: a number waits that long, the rest is sent."""
    left, called = list(scripts), []

    async def run(payload):
        called.append(payload["prompt_id"])
        for step in left.pop(0):
            if isinstance(step, (int, float)):
                await asyncio.sleep(step)
            else:
                yield step
    remote = lambda f: types.SimpleNamespace(aio=f)  # noqa: E731
    interrupt = mock.AsyncMock()
    w = types.SimpleNamespace(run=types.SimpleNamespace(remote_gen=remote(run)), interrupt=types.SimpleNamespace(remote=remote(interrupt)))
    return w, called, interrupt


async def _play(w, n, timeout):
    made = [jobs.Job({}) for _ in range(n)]
    with mock.patch.object(jobs, "worker", lambda: w), mock.patch.object(config, "WORKER_TIMEOUT_SECONDS", timeout), \
            mock.patch.object(runner, "_dispatch", asyncio.Lock()), mock.patch.object(runner.gpu, "job_ended"):
        await asyncio.gather(*(runner._run(j, {}, "key") for j in made))
    return made


def test_a_job_that_says_it_is_queued_outlives_the_timeout_and_a_silent_one_does_not():
    waits = [x for _ in range(6) for x in (0.05, QUEUED)]
    w, _, interrupt = _worker([*waits, RUNS, DONE])
    [j] = asyncio.run(_play(w, 1, 0.15))
    assert j.events[-1][0] == "done" and not interrupt.await_count
    w, _, interrupt = _worker([RUNS, 1, DONE])
    [j] = asyncio.run(_play(w, 1, 0.15))
    assert j.events[-1][0] == "failed" and "sent nothing" in j.events[-1][1]["message"]
    interrupt.assert_awaited_once_with(j.id)


def test_a_queued_job_keeps_the_next_one_out_of_the_worker():
    async def main():
        w, called, _ = _worker([QUEUED, 0.1, QUEUED, 0.1, RUNS, DONE], [RUNS, DONE])
        playing = asyncio.create_task(_play(w, 2, 5))
        await asyncio.sleep(0.1)
        assert len(called) == 1  # said "queued", but does not run yet: a third would only use up its own call's time
        await playing
        assert len(called) == 2
    asyncio.run(main())


def test_a_clip_took_what_it_ran_not_what_it_waited():
    w, _, _ = _worker([0.4, RUNS, 0.1, DONE])
    [j] = asyncio.run(_play(w, 1, 5))
    assert j.events[-1] == ("done", {"seconds": 0.1})


def test_the_container_asks_itself_only_while_a_job_runs():
    async def main():
        asked, j = [], jobs.Job({})
        with mock.patch.dict(jobs.jobs, {j.id: j}, clear=True), mock.patch.object(config, "STUDIO_AWAKE_SECONDS", 0.02), \
                mock.patch.object(awake, "_ask", lambda: asked.append(1)):
            awake.hold()
            awake.hold()  # a second job starts no second task
            assert len(awake._holding) == 1
            await asyncio.sleep(0.15)
            assert asked
            j.end("done", {})
            await asyncio.sleep(0.06)
            n = len(asked)
            await asyncio.sleep(0.08)
            assert len(asked) == n and not awake._holding
    asyncio.run(main())
