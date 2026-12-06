"""Strict shared contracts; no provider or authorization claims."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from pydantic import BaseModel

from farmmargin.core.contracts import (
    ActionOption,
    DecisionResult,
    EvidenceRef,
    Result,
    Uncertainty,
    canonical_hash,
    canonical_json,
)
from farmmargin.core.money import Money

pytestmark = pytest.mark.unit
NOW = datetime(2026, 1, 1, tzinfo=UTC)


def evidence(**changes: Any) -> EvidenceRef:
    data: dict[str, Any] = dict(
        evidence_id=uuid4(),
        source_uri=None,
        source_version="synthetic-v1",
        observed_at=NOW,
        available_at=NOW,
        quality="SYNTHETIC",
        resolution=None,
        page_or_section=None,
    )
    data.update(changes)
    return EvidenceRef.model_validate(data)


def decision(**changes: Any) -> DecisionResult:
    data: dict[str, Any] = dict(
        decision_id=uuid4(),
        status="OK",
        farm_snapshot_id=None,
        as_of=NOW,
        expires_at=NOW + timedelta(hours=1),
        evidence=(evidence(),),
        assumptions=("synthetic",),
        missing_fields=(),
        uncertainty=None,
        rule_versions=("test-v1",),
        model_versions=(),
        next_actions=(),
        trace_id="test",
        supported=True,
        permitted=True,
        freshness="FRESH",
        scope="synthetic numeric test",
        reason=None,
    )
    data.update(changes)
    return DecisionResult.model_validate(data)


def test_utc_and_precision_roundtrip() -> None:
    item = evidence(available_at=NOW.astimezone(UTC))
    assert item.available_at.tzinfo == UTC
    with pytest.raises(ValueError):
        evidence(available_at=NOW.replace(tzinfo=None))
    m = Money.model_validate_json('{"amount_paise":123}')
    assert m.amount_paise == 123
    assert canonical_json({"amount": Decimal("1.2300")}) == '{"amount":"1.23"}'
    assert canonical_hash({"b": 2, "a": Decimal("1.0")}) == canonical_hash(
        {"a": Decimal("1"), "b": 2}
    )
    assert canonical_hash(decision(decision_id=uuid4()))


@pytest.mark.parametrize("value", [float("nan"), 1.1, {1: "bad"}, {"x": {1, 2}}])
def test_canonical_json_rejects_ambiguous_values(value: Any) -> None:
    with pytest.raises(ValueError):
        canonical_json(value)


@pytest.mark.parametrize(
    "changes",
    [
        {"supported": False},
        {"permitted": False},
        {"freshness": "STALE"},
        {"missing_fields": ("area",)},
        {"expires_at": NOW},
        {"evidence": ()},
        {"evidence": (evidence(available_at=NOW + timedelta(seconds=1)),)},
    ],
)
def test_ok_cannot_hide_missing_stale_or_future_evidence(changes: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        decision(**changes)


def test_unknown_has_explicit_reason_and_no_execution() -> None:
    with pytest.raises(ValueError):
        decision(status="UNKNOWN", missing_fields=("area",))
    result = decision(status="UNKNOWN", missing_fields=("area",), reason="Area unknown")
    assert result.status == "UNKNOWN"
    with pytest.raises(ValueError):
        ActionOption.model_validate(
            dict(
                action_id=uuid4(),
                kind="purchase",
                label="Buy",
                preview_id=uuid4(),
                requires_approval=True,
                executable=True,
            )
        )


def test_result_preserves_domain_and_missing_not_zero() -> None:
    result = Result[Money].model_validate(
        dict(status="OK", data={"amount_paise": 0}, as_of=NOW, reason=None, trace_id="test")
    )
    assert result.data == Money(amount_paise=0)
    with pytest.raises(ValueError):
        Result[Money].model_validate(
            dict(status="OK", data=None, as_of=NOW, reason=None, trace_id="test")
        )
    unknown = Result[Money].model_validate(
        dict(status="UNKNOWN", data=None, as_of=NOW, reason="No verified sale", trace_id="test")
    )
    assert unknown.data is None


def test_uncertainty_quantile_bounds() -> None:
    valid = dict(
        unit="kg",
        p10="1",
        p50="2",
        p90="3",
        method="synthetic",
        coverage="0.8",
        lower="0",
        upper="4",
    )
    interval = Uncertainty.model_validate(valid)
    assert interval.p50 == Decimal(2)
    assert Uncertainty.model_validate_json(interval.model_dump_json()) == interval
    for change in ({"p10": "3"}, {"coverage": "1.1"}, {"lower": "2"}, {"upper": "2"}, {"p50": 2.0}):
        with pytest.raises(ValueError):
            Uncertainty.model_validate(valid | change)


def test_common_schema_snapshot(repo_root: Path) -> None:
    import json

    from farmmargin.core.units import NormalizedQuantity, PackageWeight

    models: list[type[BaseModel]] = [
        Money,
        NormalizedQuantity,
        PackageWeight,
        EvidenceRef,
        Uncertainty,
        ActionOption,
        DecisionResult,
        Result[Money],
    ]
    actual = {model.__name__: model.model_json_schema(mode="serialization") for model in models}
    expected = json.loads(
        (repo_root / "docs/contracts/common-v1.schema.json").read_text(encoding="utf-8")
    )
    assert actual == expected


def test_result_cannot_wrap_unknown_decision_as_ok() -> None:
    unknown = decision(status="UNKNOWN", reason="Area missing", missing_fields=("area",))
    with pytest.raises(ValueError):
        Result[DecisionResult](status="OK", data=unknown, as_of=NOW, reason=None, trace_id="test")
    assert DecisionResult.model_validate_json(unknown.model_dump_json()) == unknown


def test_canonical_utc_is_independent_of_timezone() -> None:
    from datetime import timezone

    same = NOW.astimezone(timezone(timedelta(hours=5, minutes=30)))
    assert canonical_hash({"at": NOW}) == canonical_hash({"at": same})
