"""Per-turn lease and a full orchestrator turn on the durable journal (SYNTHETIC values only)."""

from __future__ import annotations

import asyncio
import time
from dataclasses import replace

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from tests.db.test_p08_turn_journal_db import Env, env  # noqa: F401  (the module fixture)
from tests.unit.test_p08_orchestrator import Fixed, Rig, state, turn

from farmmargin.infrastructure.checkpoint_store import CheckpointKeys
from farmmargin.infrastructure.turn_journal import DbTurnJournal
from farmmargin.infrastructure.turn_lease import DbTurnLease, TurnLeaseError
from farmmargin.intelligence.graph.orchestrator import OutcomeKind, Reason, run_turn

pytestmark = [pytest.mark.db, pytest.mark.integration]
Sessions = async_sessionmaker[AsyncSession]
KEYS = CheckpointKeys("k1", {"k1": b"1" * 40})


def test_one_holder_at_a_time_and_only_the_holder_releases(env: Env) -> None:  # noqa: F811
    async def go(s: Sessions) -> list[object]:
        a, b = DbTurnLease(s, env.a), DbTurnLease(s, env.a)
        first = await a.acquire("lease:one", 60)
        second = await b.acquire("lease:one", 60)
        await b.release("lease:one", "0" * 32)  # not the holder: nothing happens
        still = await b.acquire("lease:one", 60)
        assert first is not None
        await a.release("lease:one", first)
        after = await b.acquire("lease:one", 60)
        return [first is not None, second, still, after is not None and after != first]

    assert env.run(go) == [True, None, None, True]


def test_an_expired_lease_is_taken_over_and_the_old_holder_cannot_release_it(env: Env) -> None:  # noqa: F811
    async def go(s: Sessions) -> list[object]:
        old = await DbTurnLease(s, env.a).acquire("lease:exp", 0.2)
        time.sleep(0.5)
        new = await DbTurnLease(s, env.a).acquire("lease:exp", 60)
        assert old is not None and new is not None
        await DbTurnLease(s, env.a).release("lease:exp", old)  # a stale worker: no effect
        blocked = await DbTurnLease(s, env.a).acquire("lease:exp", 60)
        return [old != new, blocked]

    assert env.run(go) == [True, None]


def test_tenants_do_not_share_leases(env: Env) -> None:  # noqa: F811
    async def go(s: Sessions) -> list[bool]:
        a = await DbTurnLease(s, env.a).acquire("lease:iso", 60)
        b = await DbTurnLease(s, env.b).acquire("lease:iso", 60)
        return [a is not None, b is not None]

    assert env.run(go) == [True, True]


def test_bad_input_is_refused(env: Env) -> None:  # noqa: F811
    async def go(s: Sessions) -> list[str]:
        lease, codes = DbTurnLease(s, env.a), []
        for key, ttl in (("bad key", 5), ("lease:ok", 0), ("lease:ok", 3600), ("lease:ok", -1)):
            with pytest.raises(TurnLeaseError) as e:
                await lease.acquire(key, ttl)
            codes.append(e.value.code)
        return codes

    assert env.run(go) == ["BAD_KEY", "BAD_TTL", "BAD_TTL", "BAD_TTL"]


def test_eight_concurrent_workers_one_winner(env: Env) -> None:  # noqa: F811
    async def go(s: Sessions) -> int:
        got = await asyncio.gather(
            *(DbTurnLease(s, env.a).acquire("lease:race", 60) for _ in range(8))
        )
        return sum(t is not None for t in got)

    assert env.run(go) == 1


def test_two_workers_on_one_turn_run_it_once_and_a_restart_replays_it(env: Env) -> None:  # noqa: F811
    handler = Fixed()
    rig = Rig(handlers={"ledger.total_spend": handler})

    async def go(s: Sessions) -> list[object]:
        wired = replace(rig.env, journal=DbTurnJournal(s, env.a, KEYS), lease=DbTurnLease(s, env.a))
        results = await asyncio.gather(
            run_turn(wired, state(), turn()), run_turn(wired, state(), turn())
        )
        restarted = replace(
            rig.env, journal=DbTurnJournal(s, env.a, KEYS), lease=DbTurnLease(s, env.a)
        )
        again = await run_turn(restarted, state(), turn())
        return [*results, again]

    first, second, again = env.run(go)
    assert handler.calls == 1  # one worker ran the service; the other waited or replayed
    kinds = sorted((r.kind.value, r.reason.value) for r in (first, second))  # type: ignore[attr-defined]
    answered = [r for r in (first, second) if r.kind is OutcomeKind.ANSWERED]  # type: ignore[attr-defined]
    assert answered, kinds
    others = [r for r in (first, second) if r not in answered]
    assert all(
        r.replayed or r.reason is Reason.TURN_IN_PROGRESS  # type: ignore[attr-defined]
        for r in others
    )
    assert again.replayed and again.kind is OutcomeKind.ANSWERED  # type: ignore[attr-defined]
    assert handler.calls == 1  # the restart called nothing
