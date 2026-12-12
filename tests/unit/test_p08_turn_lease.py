"""Per-turn lease: one worker runs a turn; others get a typed retry, never a second run."""

from __future__ import annotations

import asyncio
from dataclasses import replace

import pytest
from tests.unit.test_p08_orchestrator import Fixed, Rig, state, turn

from farmmargin.intelligence.graph.orchestrator import (
    Config,
    InMemoryTurnJournal,
    InMemoryTurnLease,
    OutcomeKind,
    Reason,
    _Final,
    run_turn,
)
from farmmargin.intelligence.graph.state import thread_id

pytestmark = pytest.mark.unit


def _key() -> str:
    st = state()
    return f"lease:{thread_id(st.tenant_id, st.request_id)}:{turn().turn_id}"


def test_a_turn_runs_once_and_releases_its_lease() -> None:
    rig = Rig()
    out = rig.go()
    assert out.kind is OutcomeKind.ANSWERED
    assert asyncio.run(rig.env.lease.acquire(_key(), 5)) is not None  # free again


def test_a_second_worker_gets_a_typed_retry_and_nothing_runs() -> None:
    handler = Fixed()
    rig = Rig(handlers={"ledger.total_spend": handler})
    assert asyncio.run(rig.env.lease.acquire(_key(), 60)) is not None  # worker one holds it
    out = rig.go()
    assert (out.kind, out.reason) == (OutcomeKind.ABSTAIN, Reason.TURN_IN_PROGRESS)
    assert handler.calls == 0 and rig.transport.calls == 0 and rig.tools.calls == []
    assert asyncio.run(rig.journal.get(f"final:{_key()[6:]}")) is None  # nothing journaled


def test_a_waiting_worker_returns_the_finished_outcome_if_it_just_landed() -> None:
    rig = Rig()
    first = rig.go()
    # worker two missed the first look at the journal (a race), then finds the final outcome
    holder = asyncio.run(rig.env.lease.acquire(_key(), 60))
    assert holder is not None

    class Late(InMemoryTurnJournal):
        def __init__(self, inner: InMemoryTurnJournal) -> None:
            self._items = inner._items
            self.reads = 0

        async def get(self, key: str) -> object | None:
            if key.startswith("final:"):
                self.reads += 1
                if self.reads == 1:
                    return None
            return self._items.get(key)

    rig.env = replace(rig.env, journal=Late(rig.journal))
    again = rig.go()
    assert again.replayed and again.kind is first.kind and again.answer == first.answer


def test_a_lease_that_cannot_be_asked_is_a_journal_error_not_a_run() -> None:
    class Broken(InMemoryTurnLease):
        async def acquire(self, key: str, ttl_s: float) -> str | None:
            raise RuntimeError("down")

    handler = Fixed()
    rig = Rig(handlers={"ledger.total_spend": handler})
    rig.env = replace(rig.env, lease=Broken())
    out = rig.go()
    assert (out.kind, out.reason) == (OutcomeKind.ESCALATE, Reason.JOURNAL_ERROR)
    assert handler.calls == 0


def test_the_first_final_outcome_is_the_turns_even_if_this_worker_lost_the_race() -> None:
    class Racy(InMemoryTurnJournal):
        """Another worker's final outcome is already stored when this worker writes its own."""

        async def put(self, key: str, value: object) -> None:
            if key.startswith("final:") and isinstance(value, _Final):
                other = replace(value.outcome, steps=value.outcome.steps + 5)
                self._items.setdefault(key, _Final(value.fingerprint, other))
                return
            await super().put(key, value)

    rig = Rig(journal=Racy())
    out = rig.go()
    assert out.replayed and out.steps >= 5  # the stored outcome, not this worker's own


def test_the_lease_must_outlast_the_longest_turn() -> None:
    with pytest.raises(ValueError):
        Config(lease_s=30.0)  # one model call's deadline: shorter than three calls plus tools
    assert Config().lease_s >= Config().deadline_s * (Config().max_model_calls + 1)


def test_a_crashed_worker_does_not_block_the_turn_for_ever() -> None:
    rig = Rig()
    assert asyncio.run(rig.env.lease.acquire(_key(), 0.01)) is not None  # holder dies
    import time

    time.sleep(0.05)
    assert rig.go().kind is OutcomeKind.ANSWERED
    assert asyncio.run(run_turn(rig.env, state(), turn())).replayed
