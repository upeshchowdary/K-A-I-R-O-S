"""F07-T04 prediction vs outcome log. All values are SYNTHETIC."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from pydantic import ValidationError

from farmmargin.domain.outcomes import (
    ConsentRequired,
    LogErased,
    Outcome,
    Prediction,
    PredictionConflict,
    PredictionLog,
    compare,
)

pytestmark = pytest.mark.unit
OK = frozenset({"margin_analysis"})
ISSUED = datetime(2025, 8, 1, 6, 0, tzinfo=UTC)


def _pred(**over: Any) -> Prediction:
    base: dict[str, Any] = dict(
        prediction_id="p-1",
        season_id="s-1",
        metric="GROSS_YIELD",
        unit="kg",
        low=Decimal("2000"),
        high=Decimal("2400"),
        horizon_start=date(2025, 10, 15),
        horizon_end=date(2026, 1, 15),
        issued_at=ISSUED,
        model_version="synthetic-model-v1",
        inputs_sha256="a" * 64,
    )
    return Prediction.model_validate(base | over)


def _out(oid: str, value: str, **over: Any) -> Outcome:
    base: dict[str, Any] = dict(
        outcome_id=oid,
        season_id="s-1",
        metric="GROSS_YIELD",
        unit="kg",
        value=Decimal(value),
        observed_on=date(2025, 11, 20),
        recorded_at=datetime(2025, 11, 21, tzinfo=UTC),
        quality="REPORTED",
        source="farmer_api",
    )
    return Outcome.model_validate(base | over)


def test_f07_t04_outcome_outside_interval_is_logged_without_overwriting_the_prediction() -> None:
    log = PredictionLog("farm-1")
    p = _pred()
    assert log.issue(p, OK) is True and log.issue(p, OK) is False  # replay
    with pytest.raises(PredictionConflict):
        log.issue(_pred(high=Decimal("3000")), OK)  # no rewriting the interval afterwards

    (low,) = log.record(_out("o-1", "1800"), OK)  # the farmer's own estimate
    assert low.status == "BELOW" and low.miss == Decimal("-200")  # signed, never clipped
    assert low.attribution_verified is False
    slip = _out(
        "o-2",
        "2550",
        quality="VERIFIED",
        evidence_ref="weighbridge-slip-sha:" + "b" * 64,
        recorded_at=datetime(2025, 11, 23, tzinfo=UTC),
    )
    (high,) = log.record(slip, OK)
    assert high.status == "ABOVE" and high.miss == Decimal("150")
    assert high.attribution_verified is True
    late_guess = _out("o-3", "2100", recorded_at=datetime(2025, 11, 25, tzinfo=UTC))
    log.record(late_guess, OK)  # a later REPORTED figure does not displace the weighbridge slip
    at = datetime(2025, 12, 1, tzinfo=UTC)
    assert log.view(OK, actor="m-1", purpose="season review", at=at)["p-1"].outcome_id == "o-2"
    assert [c.outcome_id for c in log.history("p-1")] == ["o-1", "o-2", "o-3"]
    assert log.predictions() == [p]  # the original prediction is untouched
    assert log.verify_chain()
    assert [e.kind for e in log.entries].count("ACCESS") == 1  # reads are audited

    with pytest.raises(PredictionConflict):
        log.record(_out("o-1", "1900"), OK)  # an outcome id cannot be reused either


def test_f07_t04_only_like_for_like_and_honest_timing_compare() -> None:
    p = _pred()
    saleable = _out("o", "2100", metric="SALEABLE_YIELD")
    assert compare(p, saleable).reason == "DIFFERENT_SEASON_OR_METRIC"  # gross is not saleable
    assert compare(p, _out("o", "2100", observed_on=date(2026, 3, 1))).reason == "OUTSIDE_HORIZON"
    hindsight = _pred(issued_at=datetime(2025, 11, 22, tzinfo=UTC))
    assert compare(hindsight, _out("o", "2100")).reason == "OUTCOME_KNOWN_BEFORE_PREDICTION"
    inside = compare(p, _out("o", "2400"))  # bounds are inclusive
    assert inside.status == "INSIDE" and inside.miss == Decimal(0)

    log = PredictionLog("farm-1")
    log.issue(p, OK)
    verified_late = _out(
        "o-v",
        "2600",
        quality="VERIFIED",
        evidence_ref="slip",
        observed_on=date(2026, 2, 1),
        recorded_at=datetime(2026, 2, 2, tzinfo=UTC),
    )
    log.record(_out("o-r", "2100"), OK)
    log.record(verified_late, OK)
    now = datetime(2026, 2, 3, tzinfo=UTC)
    current = log.view(OK, actor="m-1", purpose="review", at=now)["p-1"]
    assert current.outcome_id == "o-r"  # a comparable figure beats a non-comparable verified one

    for bad in (
        dict(unit="quintal"),  # gross yield is logged in kg
        dict(metric="SEASON_CASH_COST", unit="paise", low=Decimal("10.5"), high=Decimal("20")),
        dict(low=Decimal("5"), high=Decimal("4")),
    ):
        with pytest.raises(ValidationError):
            _pred(**bad)
    with pytest.raises(ValidationError):
        _out("o", "2100", quality="VERIFIED")  # verified needs evidence


def test_f07_t04_consent_erasure_and_chain() -> None:
    log = PredictionLog("farm-1")
    with pytest.raises(ConsentRequired):
        log.issue(_pred(), frozenset({"farm_records"}))
    log.issue(_pred(), OK)
    log.record(_out("o-1", "2200"), OK)
    with pytest.raises(ConsentRequired):
        log.view(frozenset(), actor="m-1", purpose="x", at=ISSUED)
    hashes = [e.sha256 for e in log.entries]

    tampered = PredictionLog("farm-1")
    tampered.entries = [e.model_copy() for e in log.entries]
    tampered.entries[1] = tampered.entries[1].model_copy(
        update={"body": tampered.entries[1].body | {"value": "9999"}}  # type: ignore[operator]
    )
    assert not tampered.verify_chain()

    log.erase(ISSUED + timedelta(days=200), request_ref="erasure-req-1")
    assert all(e.body is None for e in log.entries[:-1])
    assert [e.sha256 for e in log.entries[:-1]] == hashes and log.verify_chain()
    assert log.predictions() == [] and log.outcomes() == []
    with pytest.raises(LogErased):
        log.view(OK, actor="m-1", purpose="x", at=ISSUED)
    with pytest.raises(LogErased):
        log.issue(_pred(prediction_id="p-2"), OK)
