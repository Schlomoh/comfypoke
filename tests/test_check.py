"""tools/check.py: the acceptance test reads the history once the relay has had time to write it."""
import asyncio
import sys
from pathlib import Path
from unittest import mock

import pytest

sys.path.insert(0, str(Path(__file__).parents[1] / "tools"))
import check  # noqa: E402

ERROR = {"status": {"status_str": "error"}}


def _read(*answers):
    """What check.history makes of a server that answers these in turn and then keeps to the last, and how often it asked."""
    s = mock.MagicMock()
    s.get.return_value.__aenter__.return_value.json = mock.AsyncMock(side_effect=[*answers, *[answers[-1]] * 20])
    with mock.patch.object(check.asyncio, "sleep", mock.AsyncMock()):
        return asyncio.run(check.history(s, "", ["a", "b"])), s.get.call_count


@pytest.mark.parametrize("answers, found, asked", [
    ([{"a": ERROR, "b": ERROR}], {"a": "error", "b": "error"}, 1),
    ([{"b": ERROR}, {"b": ERROR}, {"a": ERROR, "b": ERROR}], {"a": "error", "b": "error"}, 3),  # a is filed late
    ([{"b": ERROR}], {"a": None, "b": "error"}, 20),  # a never is: said so, not waited for without end
])
def test_the_history_is_waited_for_but_not_forever(answers, found, asked):
    assert _read(*answers) == (found, asked)
