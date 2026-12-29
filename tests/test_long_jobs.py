"""A job that waits behind a long one is not taken for a wedged worker, and the studio's container stays up while any
runs (comfy_modal/comfy.py frames, studio/api/runner.py, studio/api/awake.py)."""
import asyncio
import time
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
        waiting = mock.AsyncMock(side_effect=[True, False])  # the second quiet spell is while it runs: nothing is said
        life = types.SimpleNamespace(heard=0)
        assert [m async for m in comfy.frames(ws, waiting, life)] == [None, text, text]
        assert ws.receive.await_args.kwargs == {"timeout": config.QUEUE_BEAT_SECONDS} and time.time() - life.heard < 5
    asyncio.run(main())


def test_behind_a_wedged_prompt_it_stops_saying_so():
    async def main():
        said, life = [], types.SimpleNamespace(heard=time.time())

        async def silence(timeout):
            await asyncio.sleep(0.02)
            raise asyncio.TimeoutError
        with mock.patch.object(config, "WORKER_TIMEOUT_SECONDS", 0.1), mock.patch.object(comfy, "pending", mock.AsyncMock(return_value=["p"])):
            frames = comfy.frames(types.SimpleNamespace(receive=silence), lambda: comfy.held_up(None, "", "p", life.heard), life)

            async def listen():
                async for m in frames:
                    said.append(m)
            try:
                await asyncio.wait_for(listen(), 0.5)
            except asyncio.TimeoutError:
                pass
        assert 1 <= len(said) <= 6  # for as long as the one ahead may be silent, and no longer: its own beat is no life
    asyncio.run(main())


def test_a_prompt_is_held_up_only_in_the_queue_behind_a_live_one():
    class Queue:
        async def __aenter__(self):
            return types.SimpleNamespace(json=mock.AsyncMock(return_value={"queue_running": [[0, "runs"]], "queue_pending": [[1, "waits"]]}))

        async def __aexit__(self, *_):
            pass
    s, now = types.SimpleNamespace(get=lambda url: Queue()), time.time()
    held = lambda pid, heard: asyncio.run(comfy.held_up(s, "http://x", pid, heard))  # noqa: E731
    assert held("waits", now) and not held("runs", now)
    assert not held("waits", now - config.WORKER_TIMEOUT_SECONDS - 1)  # the one ahead is wedged


def _worker(*scripts):
    """A worker whose runs, in the order they are called, each play a script: a number waits that long, the rest is sent."""
    left, called = list(scripts), []

    async def run(payload):
        called.append(payload["prompt_id"])
        for step in left.pop(0):
            if isinstance(step, (int, float)):
                await asyncio.sleep(step)
            elif isinstance(step, Exception):
                raise step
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


def test_starting_a_job_keeps_the_container_up():
    async def main():
        with mock.patch.dict(jobs.jobs, clear=True), mock.patch.object(runner, "_run", mock.AsyncMock()), \
                mock.patch.object(awake, "hold") as hold:
            runner.start({"key": {"key": ""}}, {}, {})
            hold.assert_called_once_with()
    asyncio.run(main())


def test_a_job_cancelled_before_its_turn_ends_at_once_and_never_reaches_the_worker():
    async def main():
        w, called, interrupt = _worker([RUNS, 0.2, DONE], [RUNS, DONE])
        first, second = jobs.Job({}), jobs.Job({})
        with mock.patch.object(jobs, "worker", lambda: w), mock.patch.object(runner, "_dispatch", asyncio.Lock()), \
                mock.patch.object(runner.gpu, "job_ended"), mock.patch.dict(jobs.jobs, {j.id: j for j in (first, second)}, clear=True):
            async with runner._dispatch:  # a job ahead holds the turn
                second.task = asyncio.create_task(runner._run(second, {}, "key"))
                await asyncio.sleep(0.01)
                await runner.cancel(second.id)
                assert second.events[-1] == ("failed", {"message": "cancelled"})
            await asyncio.sleep(0.05)
        assert not called and not interrupt.await_count and len(second.events) == 1
    asyncio.run(main())


def test_a_cancel_the_worker_missed_is_sent_again_while_it_waits():
    async def main():
        w, _, interrupt = _worker([0.05, QUEUED, 0.05, QUEUED, 0.05, RUNS, DONE])
        j = jobs.Job({})
        with mock.patch.object(jobs, "worker", lambda: w), mock.patch.object(runner, "_dispatch", asyncio.Lock()), \
                mock.patch.object(runner.gpu, "job_ended"), mock.patch.dict(jobs.jobs, {j.id: j}, clear=True):
            j.task = asyncio.create_task(runner._run(j, {}, "key"))
            await asyncio.sleep(0.01)
            await runner.cancel(j.id)  # during the boot: nothing there to interrupt yet
            await asyncio.sleep(0.07)
            assert interrupt.await_count == 2 and not j.began
            await j.task
    asyncio.run(main())


def test_a_job_cancelled_while_it_waits_to_try_again_does_not_run():
    for wait in (0.01, 0.05):  # before the first attempt fails, and after
        async def main():
            w, called, _ = _worker([0.03, RuntimeError("WorkerUnavailable")], [RUNS, DONE])
            j = jobs.Job({})
            sleep = asyncio.sleep
            with mock.patch.object(jobs, "worker", lambda: w), mock.patch.object(runner, "_dispatch", asyncio.Lock()), \
                    mock.patch.object(runner.gpu, "job_ended"), mock.patch.dict(jobs.jobs, {j.id: j}, clear=True), \
                    mock.patch.object(runner, "RETRY_SECONDS", 0.05):
                j.task = asyncio.create_task(runner._run(j, {}, "key"))
                await sleep(wait)
                await runner.cancel(j.id)
                await sleep(0.2)
            assert j.events[-1] == ("failed", {"message": "cancelled"}) and len(called) == 1
        asyncio.run(main())
