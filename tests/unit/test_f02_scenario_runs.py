"""F02 scenario runs: input trust rule, seed derivation, idempotency, forecast resolution and the job
handler (database calls replaced by in-memory doubles). All data are SYNTHETIC."""

import asyncio
import json
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from decimal import Decimal
from types import SimpleNamespace
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.api.v1.scenario_runs import RunBody, _parse
from farmmargin.application import scenario_runs as sr
from farmmargin.core.contracts import canonical_hash
from farmmargin.core.errors import AppError
from farmmargin.domain.scenarios import (
    Estimate,
    InputSource,
    Point,
    ScenarioComparison,
    ScenarioRequest,
    SimulationSettings,
    Unavailable,
    compare_scenarios,
)
from farmmargin.infrastructure import jobs, scenario_run_store
from farmmargin.infrastructure.scenario_run_store import StoredRun, StoredRunCorrupt

pytestmark = pytest.mark.unit

NOW = datetime(2026, 12, 10, 6, tzinfo=UTC)
ASSUMED: dict[str, Any] = {
    "provenance": "FARMER_ASSUMED",
    "reference": "SYNTHETIC: farmer's own figure",
    "farmer_approved": True,
}
FORECAST_REF = {
    "source_id": "SYNTHETIC-source",
    "market_id": "SYNTHETIC-market",
    "crop_id": "paddy",
    "variety_id": "UNSPECIFIED",
    "grade_id": "FAQ",
    "sale_on": "2027-01-10",
}


def point(value: str, source: dict[str, Any] = ASSUMED) -> dict[str, Any]:
    return {"distribution": {"kind": "POINT", "value": value}, "source": source}


def option(option_id: str, kind: str = "ALTERNATIVE", price: Any = None) -> dict[str, Any]:
    return {
        "option_id": option_id,
        "label": f"SYNTHETIC {option_id}",
        "kind": kind,
        "crop_id": "paddy",
        "variety_id": None,
        "area": {"value": "1", "unit": "ha", "source": ASSUMED},
        "saleable_yield_kg_per_ha": {
            "distribution": {"kind": "UNIFORM", "low": "4000", "high": "5000"},
            "source": ASSUMED,
        },
        "sale_price_paise_per_kg": point("2200") if price is None else price,
        "sale_on": "2027-01-10",
        "costs": [
            {
                "line_id": "inputs",
                "category": "PRODUCTION",
                "basis": "PER_HA",
                "amount_paise": point("3000000"),
                "paid_on": "2026-07-01",
            }
        ],
    }


def request(*extra: dict[str, Any]) -> dict[str, Any]:
    return {
        "season_id": "SYNTHETIC-kharif-2026",
        "data_label": "SYNTHETIC",
        "options": [option("A", "NO_CHANGE"), *extra],
        "constraints": {
            "opening_cash_paise": 0,
            "cash_floor_paise": -10_000_000,
            "cash_source": ASSUMED,
        },
    }


def submission(req: dict[str, Any], settings: dict[str, Any] | None = None) -> sr.Submission:
    return sr.Submission.model_validate_json(
        json.dumps({"request": req, "settings": settings or {"iterations": 40}})
    )


def parse_error(req: dict[str, Any], settings: dict[str, Any] | None = None) -> AppError:
    with pytest.raises(AppError) as caught:
        _parse(RunBody(consent_id=uuid4(), request=req, settings=settings or {}))
    assert caught.value.status_code == 422
    return caught.value


@pytest.mark.parametrize("provenance", ["OBSERVED", "FORECAST", "REVIEWED_PROFILE"])
@pytest.mark.parametrize("where", ["yield", "price", "cost", "area", "cash", "loan"])
def test_client_cannot_state_server_evidence(provenance: str, where: str) -> None:
    forged = {"provenance": provenance, "reference": "SYNTHETIC forged evidence"}
    req = request()
    o = req["options"][0]
    if where == "yield":
        o["saleable_yield_kg_per_ha"] = point("9000", forged)
    elif where == "price":
        o["sale_price_paise_per_kg"] = point("9900", forged)
    elif where == "cost":
        o["costs"][0]["amount_paise"] = point("1", forged)
    elif where == "area":
        o["area"]["source"] = forged
    elif where == "cash":
        req["constraints"]["cash_source"] = forged
    else:
        o["loan"] = {
            "principal_paise": 100_000,
            "annual_rate": "0.07",
            "drawdown_on": "2026-07-01",
            "repay_on": "2027-01-31",
            "source": forged,
        }
    err = parse_error(req)
    assert err.code == "UNTRUSTED_INPUT"
    assert [e.code for e in err.field_errors] == ["SERVER_RESOLVED_ONLY"]
    assert err.field_errors[0].field.endswith("source")


def test_farmer_assumption_needs_approval() -> None:
    req = request()
    req["options"][0]["saleable_yield_kg_per_ha"]["source"] = ASSUMED | {"farmer_approved": False}
    err = parse_error(req)
    assert err.code == "UNTRUSTED_INPUT"
    assert [(e.field, e.code) for e in err.field_errors] == [
        ("options.A.saleable_yield_kg_per_ha.source", "ASSUMPTION_NOT_APPROVED")
    ]


def test_verified_subsidy_calendar_and_forecast_date_are_server_only() -> None:
    req = request(option("B", price={"forecast": FORECAST_REF | {"sale_on": "2027-02-01"}}))
    req["options"][0]["subsidies"] = [
        {
            "subsidy_id": "pm-kisan",
            "amount_paise": 200_000,
            "expected_on": "2026-08-01",
            "status": "SANCTIONED_VERIFIED",
            "evidence_ref": "SYNTHETIC letter",
        }
    ]
    req["options"][0]["calendar_violation"] = "SYNTHETIC"
    codes = {(e.field, e.code) for e in parse_error(req).field_errors}
    assert codes == {
        ("options.A.subsidies.pm-kisan.status", "SERVER_RESOLVED_ONLY"),
        ("options.A.calendar_violation", "SERVER_RESOLVED_ONLY"),
        ("options.B.sale_price_paise_per_kg.forecast.sale_on", "FORECAST_DATE_MISMATCH"),
    }


def test_request_bounds_and_floats() -> None:
    too_many = request(*(option(f"X{i}") for i in range(6)))  # 7 options
    err = parse_error(too_many)
    assert err.code == "INVALID_SCENARIO"
    assert any(e.field == "request.options" for e in err.field_errors)
    assert parse_error(request(), {"iterations": 50_001}).code == "INVALID_SCENARIO"
    assert parse_error(request(), {"time_budget_ms": 120_001}).code == "INVALID_SCENARIO"
    assert parse_error(request(), {"seed": -1}).code == "INVALID_SCENARIO"
    with pytest.raises(ValueError, match="floats"):
        RunBody(consent_id=uuid4(), request=request() | {"x": 1.5})
    assert sr.trust_problems(submission(request(option("B"))).request) == []


async def _resolved(req: dict[str, Any], resolver: sr.ForecastResolver) -> ScenarioRequest:
    return await sr.resolve_request(AsyncSession(), submission(req).request, resolver, NOW)


def test_unconnected_forecast_source_makes_the_option_unsupported() -> None:
    req = request(option("B", price={"forecast": FORECAST_REF}))
    resolved = asyncio.run(_resolved(req, sr.resolve_baseline_forecast))
    assert resolved.options[1].sale_price_paise_per_kg == Unavailable(
        reason="FORECAST_HORIZON_NOT_SUPPORTED:31d"
    )
    settings = sr.settle(resolved, submission(req).settings)[1]
    result = compare_scenarios(resolved, settings)
    a, b = result.options
    assert (a.status, b.status) == ("FEASIBLE", "UNSUPPORTED")
    assert b.missing == ("sale_price_paise_per_kg: FORECAST_HORIZON_NOT_SUPPORTED:31d",)
    assert result.ranking == ("A",)


def test_resolved_forecast_is_stored_and_a_mislabelled_one_is_refused() -> None:
    seen: list[tuple[sr.ForecastReference, datetime]] = []

    async def good(db: AsyncSession, ref: sr.ForecastReference, now: datetime) -> Estimate:
        seen.append((ref, now))
        return Estimate(
            distribution=Point(value=Decimal(2300)),
            source=InputSource(provenance="FORECAST", reference="m01:SYNTHETIC"),
        )

    async def bad(db: AsyncSession, ref: sr.ForecastReference, now: datetime) -> Estimate:
        return Estimate(
            distribution=Point(value=Decimal(2300)),
            source=InputSource(provenance="OBSERVED", reference="SYNTHETIC"),
        )

    req = request(option("B", price={"forecast": FORECAST_REF}))
    price = asyncio.run(_resolved(req, good)).options[1].sale_price_paise_per_kg
    assert isinstance(price, Estimate) and price.source.provenance == "FORECAST"
    assert seen[0][0].market_id == "SYNTHETIC-market" and seen[0][1] == NOW
    assert asyncio.run(_resolved(req, bad)).options[1].sale_price_paise_per_kg == Unavailable(
        reason="FORECAST_RESOLUTION_INVALID"
    )


def test_seed_is_derived_from_the_request_hash_unless_given() -> None:
    sub = submission(request(option("B")))
    req = asyncio.run(_resolved(request(option("B")), sr.resolve_baseline_forecast))
    sha, settings, source = sr.settle(req, sub.settings)
    assert sha == canonical_hash(req.model_dump(mode="json"))
    assert source == "DERIVED_FROM_REQUEST_SHA256"
    assert settings.seed == sr.derived_seed(sha) and 0 <= settings.seed < 2**63
    assert sr.settle(req, sub.settings) == (sha, settings, source)  # deterministic
    first, again = compare_scenarios(req, settings), compare_scenarios(req, settings)
    assert first == again and first.seed == settings.seed
    other = asyncio.run(_resolved(request(option("C")), sr.resolve_baseline_forecast))
    assert sr.settle(other, sub.settings)[1].seed != settings.seed
    given = submission(request(option("B")), {"seed": 7, "iterations": 40}).settings
    assert sr.settle(req, given)[1:] == (settings.model_copy(update={"seed": 7}), "CLIENT")


def _stored(**changes: Any) -> StoredRun:
    req = ScenarioRequest.model_validate_json(json.dumps(request()))
    base: dict[str, Any] = dict(
        run_id=uuid4(),
        farm_id=uuid4(),
        consent_id=uuid4(),
        job_id=uuid4(),
        job_status="QUEUED",
        actor_id=UUID(int=1),
        submission_sha256="a" * 64,
        request=req,
        request_sha256=canonical_hash(req.model_dump(mode="json")),
        settings=SimulationSettings(seed=1, iterations=20),
        seed_source="CLIENT",
        created_at=NOW,
        result=None,
        outcome=None,
        finished_at=None,
    )
    return StoredRun(**(base | changes))


def test_idempotency_replays_only_the_same_member_and_submission() -> None:
    farm, consent = uuid4(), uuid4()
    sub = submission(request())
    sha = sr.submission_sha256(farm, consent, sub)
    prior = _stored(submission_sha256=sha)
    assert sr.is_replay(prior, sha, UUID(int=1))
    assert not sr.is_replay(prior, sha, UUID(int=2))  # another member's key
    for other in (
        sr.submission_sha256(uuid4(), consent, sub),
        sr.submission_sha256(farm, uuid4(), sub),
        sr.submission_sha256(farm, consent, submission(request(), {"iterations": 41})),
        sr.submission_sha256(farm, consent, submission(request(option("B")))),
    ):
        assert other != sha and not sr.is_replay(prior, other, UUID(int=1))


def test_run_status_follows_the_job_and_stored_outcome() -> None:
    run = _stored()
    result = compare_scenarios(run.request, run.settings)
    assert sr.run_status(run) == "QUEUED"
    assert sr.run_status(_stored(job_status="FAILED")) == "FAILED"
    done = _stored(job_status="SUCCEEDED", result=result, outcome="SUCCEEDED", finished_at=NOW)
    assert sr.run_status(done) == "SUCCEEDED"
    with pytest.raises(StoredRunCorrupt):
        sr.run_status(_stored(job_status="SUCCEEDED"))
    ticks = iter(range(0, 10**12, 10**9))  # one second per clock read
    timed_out = compare_scenarios(
        run.request, SimulationSettings(seed=1, time_budget_ms=1), clock_ns=lambda: next(ticks)
    )
    assert timed_out.monte_carlo.status == "TIMEOUT" and timed_out.monte_carlo.summaries == ()
    assert sr.outcome(timed_out) == "TIMED_OUT" and sr.outcome(result) == "SUCCEEDED"


def test_store_rehashes_and_revalidates_rows() -> None:
    run = _stored(job_status="SUCCEEDED")
    result = compare_scenarios(run.request, run.settings)
    doc = result.model_dump(mode="json")
    row: dict[str, Any] = dict(
        id=run.run_id,
        farm_id=run.farm_id,
        consent_id=run.consent_id,
        job_id=run.job_id,
        job_status="SUCCEEDED",
        actor_membership_id=run.actor_id,
        submission_sha256=run.submission_sha256,
        request=json.loads(json.dumps(run.request.model_dump(mode="json"))),
        request_sha256=run.request_sha256,
        settings=run.settings.model_dump(mode="json"),
        seed_source="CLIENT",
        created_at=NOW,
        result=json.loads(json.dumps(doc)),
        result_sha256=canonical_hash(doc),
        outcome="SUCCEEDED",
        finished_at=NOW,
    )
    loaded = scenario_run_store._run(SimpleNamespace(_mapping=row))
    assert loaded.result == result and loaded.request == run.request
    row["result"]["seed"] = 2
    with pytest.raises(StoredRunCorrupt):
        scenario_run_store._run(SimpleNamespace(_mapping=row))


class FakeJobs:
    """In-memory stand-in for the fenced job calls used by `run_next`."""

    def __init__(self, run: StoredRun) -> None:
        self.run = run
        self.queue = [run.job_id]
        self.finished: list[bool] = []
        self.recorded: list[tuple[UUID, ScenarioComparison, str]] = []
        self.heartbeats = 0
        self.alive = True

    def install(self, mp: pytest.MonkeyPatch) -> None:
        async def claim(db: object, trace: str, *, kind: str) -> tuple[UUID, UUID] | None:
            assert kind == "scenario-run"
            return (self.queue.pop(), uuid4()) if self.queue else None

        async def for_job(db: object, job: UUID) -> StoredRun | None:
            return self.run if job == self.run.job_id else None

        async def heartbeat(db: object, job: UUID, attempt: UUID) -> bool:
            self.heartbeats += 1
            return self.alive

        async def finish(
            db: object, job: UUID, attempt: UUID, trace: str, *, retryable: bool = False
        ) -> bool:
            self.finished.append(retryable)
            if retryable:
                self.queue.append(job)
            return True

        async def status(db: object, job: UUID) -> str:
            return "QUEUED" if self.finished[-1] else "SUCCEEDED"

        async def record(db: object, run_id: UUID, result: ScenarioComparison, out: str) -> None:
            self.recorded.append((run_id, result, out))

        mp.setattr(jobs, "claim", claim)
        mp.setattr(jobs, "heartbeat", heartbeat)
        mp.setattr(jobs, "finish", finish)
        mp.setattr(jobs, "status", status)
        mp.setattr(scenario_run_store, "for_job", for_job)
        mp.setattr(scenario_run_store, "record_result", record)


@asynccontextmanager
async def no_db() -> AsyncIterator[AsyncSession]:
    yield AsyncSession()


def test_handler_retries_a_crash_and_stores_the_identical_result_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    run = _stored()
    fake = FakeJobs(run)
    fake.install(monkeypatch)
    calls = 0

    def crash_then_run(req: ScenarioRequest, settings: SimulationSettings) -> ScenarioComparison:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise RuntimeError("SYNTHETIC worker crash")
        return compare_scenarios(req, settings)

    assert asyncio.run(sr.run_next(no_db, "t1", compute=crash_then_run)) == run.job_id
    assert fake.finished == [True] and fake.recorded == []  # nothing stored, job re-queued
    assert asyncio.run(sr.run_next(no_db, "t2", compute=crash_then_run)) == run.job_id
    assert fake.finished == [True, False]
    [(run_id, result, out)] = fake.recorded
    assert run_id == run.run_id and out == "SUCCEEDED"
    assert result == compare_scenarios(run.request, run.settings)  # seeded: identical on retry
    assert asyncio.run(sr.run_next(no_db, "t3")) is None  # nothing left to claim


def test_handler_heartbeats_and_abandons_a_lost_lease(monkeypatch: pytest.MonkeyPatch) -> None:
    run = _stored()

    def slow(req: ScenarioRequest, settings: SimulationSettings) -> ScenarioComparison:
        time.sleep(0.2)
        return compare_scenarios(req, settings)

    live = FakeJobs(run)
    live.install(monkeypatch)
    assert asyncio.run(sr.run_next(no_db, "t", compute=slow, heartbeat_seconds=0.02)) == run.job_id
    assert live.heartbeats >= 1 and live.finished == [False] and len(live.recorded) == 1

    lost = FakeJobs(run)
    lost.alive = False
    lost.install(monkeypatch)
    assert asyncio.run(sr.run_next(no_db, "t", compute=slow, heartbeat_seconds=0.02)) == run.job_id
    assert lost.heartbeats == 1 and lost.finished == [] and lost.recorded == []


@pytest.mark.unit
def test_forecast_resolver_counts_horizon_from_latest_issue() -> None:
    """Sale dates outside the baseline horizons are refused before any read; the horizon is
    counted from the latest 09:00 IST issue (today at 11:30 IST, yesterday at 08:30 IST)."""

    def reason(sale_on: str, now: datetime) -> str:
        ref = sr.ForecastReference.model_validate(FORECAST_REF | {"sale_on": sale_on}, strict=False)
        got = asyncio.run(sr.resolve_baseline_forecast(AsyncSession(), ref, now))
        assert isinstance(got, Unavailable)
        return got.reason

    early = datetime(2026, 12, 10, 3, 0, tzinfo=UTC)  # 08:30 IST: latest issue is 9 Dec
    assert reason("2026-12-12", NOW) == "FORECAST_HORIZON_NOT_SUPPORTED:2d"
    assert reason("2026-12-11", early) == "FORECAST_HORIZON_NOT_SUPPORTED:2d"
    assert reason("2026-12-10", NOW) == "FORECAST_HORIZON_NOT_SUPPORTED:0d"
    assert reason("2026-12-01", NOW) == "FORECAST_HORIZON_NOT_SUPPORTED:-9d"
