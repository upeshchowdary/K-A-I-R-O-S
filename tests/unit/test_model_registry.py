"""P05 model registry and model cards. SYNTHETIC fixtures only.

Every metric value, source and model below is made up for the test. Cards marked `data_kind=REAL`
exercise the promotion path only; they describe no real model and no real data.
"""

import json
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from pydantic import ValidationError

from farmmargin.core.contracts import canonical_json
from farmmargin.intelligence.ml.forecast import BacktestReport, Score, SeriesKey
from farmmargin.intelligence.ml.registry import (
    MAX_REVIEW_VALIDITY,
    Entry,
    EntryKey,
    HorizonScore,
    ModelCard,
    Registry,
    RegistryEvent,
    RegistryRejected,
    baseline_scores,
    beats_baselines,
    card_sha256,
    report_sha256,
)

pytestmark = pytest.mark.unit
T0 = datetime(2026, 12, 1, 4, 30, tzinfo=UTC)
SHA = "a" * 64
H = (1, 3, 7, 14)


def _score(h: int, err: str, n: int = 40, cov: str | None = "0.80") -> dict[str, Any]:
    e = err
    return {
        "horizon_days": h,
        "n": n,
        "mae": e,
        "rmse": e,
        "mase": e,
        "pinball_p10": e,
        "pinball_p50": e,
        "pinball_p90": e,
        "coverage_p10_p90": cov,
    }


def _card_doc(
    version: str = "v1",
    *,
    kind: str = "REAL",
    cand: dict[int, str] | None = None,
    base: dict[int, str] | None = None,
    tolerance: str = "0",
    authorized: bool = True,
    **over: Any,
) -> dict[str, Any]:
    cand = cand or dict.fromkeys(H, "0.90")
    base = base or dict.fromkeys(H, "1.00")
    doc: dict[str, Any] = {
        "model_id": "m01-synthetic-gbm",
        "version": version,
        "target": "M01",
        "series_scope": "SYNTHETIC|paddy|all-markets",
        "intended_use": "SYNTHETIC test card: daily modal price P10/P50/P90 at 1-14 days",
        "out_of_scope_uses": ["farm-gate sale price", "horizons beyond 14 days"],
        "training_start": "2024-01-01",
        "training_end": "2025-12-31",
        "data_sources": [
            {
                "source_id": "synthetic-mandi-series",
                "licence": "SYNTHETIC (test fixture, no rights needed)",
                "manifest_sha256": SHA,
                "authorized": authorized,
            }
        ],
        "data_kind": kind,
        "feature_version": "m01-features-2026-12",
        "policy": "m01-baselines-2026-12",
        "horizons": list(H),
        "gates": [
            {"metric": "MASE", "tolerance": tolerance},
            {"metric": "PINBALL_P50", "tolerance": tolerance},
        ],
        "coverage_floor": None,
        "min_paired": 30,
        "metrics": {
            "report_sha256": "b" * 64,
            "data_kind": kind,
            "feature_version": "m01-features-2026-12",
            "first_issue": "2026-01-01",
            "last_issue": "2026-06-30",
            "candidate": [_score(h, cand[h]) for h in H],
            "baselines": [
                {"method": m, "scores": [_score(h, base[h]) for h in H]}
                for m in ("LAST_OBSERVED", "SEASONAL_NAIVE_7")
            ],
        },
        "known_limits": ["SYNTHETIC fixture; says nothing about real markets"],
        "subgroup_notes": ["No subgroup evaluation: synthetic single scope"],
    }
    doc.update(over)
    return doc


def card(version: str = "v1", **kw: Any) -> ModelCard:
    return ModelCard.model_validate_json(canonical_json(_card_doc(version, **kw)))


def k(version: str) -> EntryKey:
    return EntryKey(model_id="m01-synthetic-gbm", version=version)


def step(reg: Registry, version: str, action: Any, actor: str, at: datetime, **kw: Any) -> Registry:
    return reg.append(reg.decide(k(version), action, actor=actor, at=at, **kw))


def promote(reg: Registry, version: str, actor: str = "rita", at: datetime = T0) -> Registry:
    return step(reg, version, "PROMOTE", actor, at, review_valid_until=at + timedelta(days=90))


def candidate(version: str = "v1", reg: Registry | None = None, **kw: Any) -> Registry:
    reg = reg or Registry([], [])
    reg = reg.with_entry(reg.register(card(version, **kw), actor="omar", at=T0))
    return step(reg, version, "SUBMIT", "sana", T0)


# ---------- cards and hashes ----------


def test_card_hash_is_stable_and_content_bound() -> None:
    a = card()
    assert card_sha256(a) == card_sha256(card())
    # Same numbers written differently hash the same; a round trip through storage keeps it.
    b = card(cand=dict.fromkeys(H, "0.9000"))
    assert card_sha256(b) == card_sha256(a)
    stored = ModelCard.model_validate_json(canonical_json(a))
    assert card_sha256(stored) == card_sha256(a)
    assert card_sha256(card(known_limits=["another limit"])) != card_sha256(a)


@pytest.mark.parametrize(
    "change",
    [
        {"training_start": "2026-01-01"},  # after training_end
        {"min_paired": 29},
        {"gates": [{"metric": "MASE", "tolerance": "0"}, {"metric": "MASE", "tolerance": "0.1"}]},
        {"gates": [{"metric": "MASE", "tolerance": "0.26"}]},  # beyond the 25% cap
        {"horizons": [3, 1]},
        {"known_limits": []},
        {"out_of_scope_uses": []},
        {"data_kind": "SYNTHETIC"},  # card says synthetic, its evaluation says real
        {"feature_version": "other"},
    ],
)
def test_card_refuses_incoherent_documents(change: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        ModelCard.model_validate_json(canonical_json(_card_doc() | change))


def test_card_refuses_float_metrics() -> None:
    doc = _card_doc()
    doc["metrics"]["candidate"][0]["mase"] = 0.9
    with pytest.raises(ValueError):
        canonical_json(doc)
    with pytest.raises(ValidationError):
        HorizonScore.model_validate_json(json.dumps(_score(1, "0.9") | {"mase": 0.9}))
    assert HorizonScore.model_validate_json(json.dumps(_score(1, "0.9"))).mase == Decimal("0.9")


# ---------- the beats-every-baseline gate ----------


def test_gate_passes_when_candidate_beats_every_baseline_everywhere() -> None:
    gate = beats_baselines(card())
    assert gate.passed and gate.failures == ()


def test_gate_tolerance_edges() -> None:
    # h=1 worse by exactly the 5% tolerance, better elsewhere: passes.
    cand = {1: "1.05", 3: "0.90", 7: "0.90", 14: "0.90"}
    assert beats_baselines(card(cand=cand, tolerance="0.05")).passed
    # A hair beyond the tolerance at one horizon fails, even though the total is better.
    cand[1] = "1.0500001"
    gate = beats_baselines(card(cand=cand, tolerance="0.05"))
    assert not gate.passed
    assert "WORSE_BEYOND_TOLERANCE:MASE:LAST_OBSERVED:h1" in gate.failures
    # With zero tolerance any horizon worse than the baseline fails.
    assert not beats_baselines(card(cand={1: "1.01", 3: "0.5", 7: "0.5", 14: "0.5"})).passed


def test_gate_tie_is_not_a_win() -> None:
    gate = beats_baselines(card(cand=dict.fromkeys(H, "1.00")))
    assert not gate.passed
    assert "NOT_BETTER_OVERALL:MASE:LAST_OBSERVED" in gate.failures
    # Within tolerance at every horizon but worse in total: still not a win.
    gate = beats_baselines(card(cand=dict.fromkeys(H, "1.02"), tolerance="0.05"))
    assert gate.failures == tuple(
        f"NOT_BETTER_OVERALL:{m}:{b}"
        for b in ("LAST_OBSERVED", "SEASONAL_NAIVE_7")
        for m in ("MASE", "PINBALL_P50")
    )


def test_gate_unknown_metric_is_never_zero() -> None:
    doc = _card_doc()
    doc["metrics"]["candidate"][2]["mase"] = None  # e.g. MASE scale was 0
    gate = beats_baselines(ModelCard.model_validate_json(canonical_json(doc)))
    assert not gate.passed
    assert "METRIC_UNKNOWN:MASE:LAST_OBSERVED:h7" in gate.failures
    assert not any(f.startswith("NOT_BETTER_OVERALL:MASE") for f in gate.failures)


def test_gate_requires_pairing_support_horizons_and_coverage() -> None:
    doc = _card_doc()
    doc["metrics"]["baselines"][1]["scores"][0]["n"] = 41
    doc["metrics"]["candidate"][3] = _score(14, "0.9", n=29)
    doc["metrics"]["baselines"][0]["scores"] = doc["metrics"]["baselines"][0]["scores"][:3]
    doc["coverage_floor"] = "0.75"
    doc["metrics"]["candidate"][1]["coverage_p10_p90"] = "0.70"
    doc["metrics"]["candidate"][2]["coverage_p10_p90"] = None
    failures = beats_baselines(ModelCard.model_validate_json(canonical_json(doc))).failures
    for f in (
        "UNPAIRED:SEASONAL_NAIVE_7:h1",
        "TOO_FEW_PAIRED:h14",
        "MISSING_HORIZON:LAST_OBSERVED:h14",
        "COVERAGE_BELOW_FLOOR:h3",
        "COVERAGE_BELOW_FLOOR:h7",
    ):
        assert f in failures


def test_baseline_scores_come_from_a_backtest_report() -> None:
    key = SeriesKey(market_id="SYN-1", crop_id="paddy", variety_id="UNSPECIFIED", grade_id="FAQ")
    scores = tuple(
        Score(
            method=m,
            horizon_days=h,
            n=40,
            mae=Decimal("1.2"),
            rmse=Decimal("1.5"),
            bias=Decimal("0.1"),
            mase=Decimal("1.1"),
            pinball_p50=Decimal("0.6"),
            n_interval=40,
            pinball_p10=Decimal("0.3"),
            pinball_p90=Decimal("0.3"),
            coverage_p10_p90=Decimal("0.8"),
            mean_width=Decimal("4"),
            abstained=0,
            unsupported=0,
        )
        for h in (7, 1)
        for m in ("LAST_OBSERVED", "SEASONAL_NAIVE_7")
    )
    report = BacktestReport(
        key=key,
        first_issue=date(2026, 1, 1),
        last_issue=date(2026, 3, 1),
        issues=60,
        label_as_of=T0,
        mase_scale=Decimal("1"),
        mase_scale_pairs=50,
        labels_closed={1: 0, 7: 0},
        labels_missing={1: 0, 7: 0},
        scores=scores,
        forecasts_sha256=SHA,
    )
    got = baseline_scores(report, "LAST_OBSERVED")
    assert [s.horizon_days for s in got.scores] == [1, 7]
    assert got.scores[0].mase == Decimal("1.1")
    assert report_sha256(report) == report_sha256(report.model_copy())
    assert report_sha256(report) != report_sha256(report.model_copy(update={"issues": 61}))


# ---------- transitions and reviewers ----------


def test_happy_path_and_states() -> None:
    reg = Registry([], [])
    entry = reg.register(card(), actor="omar", at=T0)
    reg = reg.with_entry(entry)
    assert reg.state(k("v1")) == "REGISTERED"
    with pytest.raises(RegistryRejected) as exc:
        reg.register(card(), actor="omar", at=T0)
    assert exc.value.code == "ALREADY_REGISTERED"
    with pytest.raises(RegistryRejected) as exc:  # no promotion without a submission
        promote(reg, "v1")
    assert exc.value.code == "ILLEGAL_TRANSITION"
    reg = step(reg, "v1", "SUBMIT", "sana", T0)
    assert reg.state(k("v1")) == "CANDIDATE"
    assert reg.champion("M01", "SYNTHETIC|paddy|all-markets", T0) is None
    reg = promote(reg, "v1")
    assert reg.state(k("v1")) == "CHAMPION"
    champ = reg.champion("M01", "SYNTHETIC|paddy|all-markets", T0)
    assert champ is not None and champ.status == "ACTIVE" and champ.promoted_by == "rita"


@pytest.mark.parametrize("reviewer", ["omar", "sana"])  # registrant, submitter
def test_self_review_refused(reviewer: str) -> None:
    with pytest.raises(RegistryRejected) as exc:
        promote(candidate(), "v1", actor=reviewer)
    assert exc.value.code == "SELF_REVIEW" and exc.value.status == 403


def test_synthetic_card_never_champion() -> None:
    reg = candidate(kind="SYNTHETIC")
    assert reg.state(k("v1")) == "CANDIDATE"  # it may be submitted to exercise the pipeline
    with pytest.raises(RegistryRejected) as exc:
        promote(reg, "v1")
    assert exc.value.code == "SYNTHETIC_EVIDENCE"
    with pytest.raises(RegistryRejected) as exc:
        promote(candidate(authorized=False), "v1")
    assert exc.value.code == "UNAUTHORIZED_DATA"
    with pytest.raises(RegistryRejected) as exc:
        promote(candidate(cand=dict.fromkeys(H, "1.00")), "v1")
    assert exc.value.code == "BASELINES_NOT_BEATEN"


def test_review_expiry_bounds_and_expired_champion_not_served() -> None:
    reg = candidate()
    for until in (T0, T0 + MAX_REVIEW_VALIDITY + timedelta(microseconds=1), None):
        with pytest.raises(RegistryRejected) as exc:
            reg.decide(k("v1"), "PROMOTE", actor="rita", at=T0, review_valid_until=until)
        assert exc.value.code == "INVALID_REVIEW_EXPIRY"
    reg = step(reg, "v1", "PROMOTE", "rita", T0, review_valid_until=T0 + MAX_REVIEW_VALIDITY)
    later = T0 + MAX_REVIEW_VALIDITY
    champ = reg.champion("M01", "SYNTHETIC|paddy|all-markets", later)
    assert champ is not None and champ.status == "REVIEW_EXPIRED"


def test_reject_and_retire_need_reasons_and_are_scoped() -> None:
    reg = candidate()
    with pytest.raises(RegistryRejected) as exc:
        step(reg, "v1", "REJECT", "rita", T0)
    assert exc.value.code == "REASON_REQUIRED"
    with pytest.raises(RegistryRejected) as exc:
        step(reg, "v1", "RETIRE", "rita", T0, reason="not champion")
    assert exc.value.code == "ILLEGAL_TRANSITION"
    rejected = step(reg, "v1", "REJECT", "rita", T0, reason="pilot district worse")
    assert rejected.state(k("v1")) == "REJECTED"
    for action in ("SUBMIT", "PROMOTE", "REJECT"):
        with pytest.raises(RegistryRejected):
            rejected.decide(k("v1"), action, actor="rita", at=T0, reason="x")
    live = promote(reg, "v1")
    retired = step(live, "v1", "RETIRE", "rita", T0, reason="drift review")
    assert retired.state(k("v1")) == "RETIRED"
    assert retired.champion("M01", "SYNTHETIC|paddy|all-markets", T0) is None


def test_one_champion_per_scope_and_rollback() -> None:
    reg = promote(candidate("v1"), "v1")
    reg = candidate("v2", reg, cand=dict.fromkeys(H, "0.80"))
    ev = reg.decide(
        k("v2"), "PROMOTE", actor="rita", at=T0, review_valid_until=T0 + timedelta(days=30)
    )
    assert ev.replaces == k("v1")  # the demotion is part of the same event
    reg = reg.append(ev)
    assert (reg.state(k("v1")), reg.state(k("v2"))) == ("RETIRED", "CHAMPION")
    # Rollback: a reviewer re-promotes v1; v2 is retired by that same event.
    reg = promote(reg, "v1", actor="rita")
    assert (reg.state(k("v1")), reg.state(k("v2"))) == ("CHAMPION", "RETIRED")
    champ = reg.champion("M01", "SYNTHETIC|paddy|all-markets", T0)
    assert champ is not None and champ.entry.key == k("v1")
    # Another scope keeps its own champion.
    other = candidate("v9", reg, series_scope="SYNTHETIC|paddy|guntur")
    other = promote(other, "v9")
    assert other.state(k("v1")) == "CHAMPION" and other.state(k("v9")) == "CHAMPION"


def test_replay_refuses_tampered_history() -> None:
    reg = promote(candidate(), "v1")
    entries, events = [reg.entry(k("v1"))], list(reg.events)
    assert Registry(entries, events).state(k("v1")) == "CHAMPION"
    forged = [
        [events[0], events[1].model_copy(update={"actor": "omar"})],  # self-review
        [events[0], events[1].model_copy(update={"scope_seq": 3})],  # gap
        [events[1]],  # promotion with no submission
        [events[0], events[1].model_copy(update={"replaces": k("v0")})],
        [events[0], events[0].model_copy(update={"scope_seq": 2})],  # submitted twice
    ]
    for history in forged:
        with pytest.raises(RegistryRejected) as exc:
            Registry(entries, history)
        assert exc.value.code == "REGISTRY_INTEGRITY"
    with pytest.raises(ValidationError):  # an edited card no longer matches its hash
        Entry(
            card=card(known_limits=["edited"]),
            card_sha256=entries[0].card_sha256,
            registered_by="omar",
            registered_at=T0,
        )
    synthetic = candidate(kind="SYNTHETIC")
    smuggled = RegistryEvent(
        key=k("v1"),
        target="M01",
        series_scope="SYNTHETIC|paddy|all-markets",
        scope_seq=2,
        action="PROMOTE",
        actor="rita",
        at=T0,
        review_valid_until=T0 + timedelta(days=1),
        gate_sha256=SHA,
    )
    with pytest.raises(RegistryRejected) as exc:
        synthetic.append(smuggled)
    assert exc.value.code == "REGISTRY_INTEGRITY"


def test_event_shape_rules() -> None:
    base: dict[str, Any] = {
        "key": k("v1"),
        "target": "M01",
        "series_scope": "s",
        "scope_seq": 1,
        "actor": "rita",
        "at": T0,
    }
    with pytest.raises(ValidationError):  # promotion without expiry and gate hash
        RegistryEvent(**base, action="PROMOTE")
    with pytest.raises(ValidationError):  # only promotions replace
        RegistryEvent(**base, action="SUBMIT", replaces=k("v0"))
    with pytest.raises(ValidationError):  # retire needs a reason
        RegistryEvent(**base, action="RETIRE")
