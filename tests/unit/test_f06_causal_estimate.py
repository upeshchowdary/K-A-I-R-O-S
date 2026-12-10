"""F06-T01..T03 domain checks on SYNTHETIC data with a known ground truth."""

import random
from datetime import UTC, datetime, timedelta

import pytest

from farmmargin.domain.causal.estimate import (
    CovariateSpec,
    Design,
    EvidenceItem,
    Obs,
    Status,
    Tier,
    approve,
    estimate_att,
    runtime_visible,
    summarize_evidence,
)

pytestmark = pytest.mark.unit

T0 = datetime(2026, 6, 1, tzinfo=UTC)
TRUTH = 100.0
DESIGN = Design(
    question="SYNTHETIC: effect of drip on margin per ha",
    crop="paddy", region="IN-AP.guntur@2025", time_zero=T0, declared_confounders=("water",),
)  # fmt: skip


def farms(n: int, seed: int, *, with_water: bool = True, crop: str = "paddy") -> list[Obs]:
    rng = random.Random(seed)
    out = []
    for i in range(n):
        high = rng.random() < 0.5
        treated = rng.random() < (0.8 if high else 0.2)  # high-water farms adopt more...
        y = 1000 + 400 * high + TRUTH * treated + rng.gauss(0, 50)  # ...and yield more anyway
        out.append(
            Obs(
                f"f{seed}-{i}", treated, y, crop, "IN-AP.guntur@2025", True,
                {"water": "high" if high else "low"} if with_water else {},
                {"baseline": 10 + 5 * high + rng.gauss(0, 1)},
            )
        )  # fmt: skip
    return out


def test_t01_raw_difference_is_confounded_and_adjustment_recovers_truth() -> None:
    est = estimate_att(farms(400, 1), DESIGN, covariate_names=("baseline",), rounds=200)
    assert est.status is Status.ESTIMATED and est.raw_difference is not None and est.att is not None
    assert est.raw_difference - TRUTH > 100  # the naive comparison overstates the effect badly
    assert abs(est.att - TRUTH) < 30
    assert est.ci_low is not None and est.ci_high is not None
    assert est.ci_low <= TRUTH <= est.ci_high
    assert est.causal_claim and est.tier is Tier.ADJUSTED_ESTIMATE
    assert est.max_abs_smd is not None and est.max_abs_smd < 0.1


def test_t01_interval_coverage_across_simulations() -> None:
    hits = 0
    for seed in range(20):
        est = estimate_att(farms(300, 100 + seed), DESIGN, rounds=100)
        assert est.ci_low is not None and est.ci_high is not None
        hits += est.ci_low <= TRUTH <= est.ci_high
    assert hits >= 17  # predeclared: at least 85% of nominal-95% intervals cover the known truth


def test_t01_missing_confounder_limits_the_claim() -> None:
    est = estimate_att(farms(400, 2, with_water=False), DESIGN, rounds=100)
    assert "MISSING_CONFOUNDER:water" in est.limitations
    assert est.causal_claim is False and est.tier is Tier.OBSERVATIONAL_ASSOCIATION
    assert est.att is not None and est.att - TRUTH > 100  # biased, and said so


def test_t02_tiny_cohort_is_suppressed_with_no_numbers() -> None:
    est = estimate_att(farms(40, 3)[:7], DESIGN)
    assert est.status is Status.SUPPRESSED
    assert (est.att, est.raw_difference, est.n_farms_treated, est.n_farms_control) == (
        None,
        None,
        0,
        0,
    )


def test_t02_privacy_floor_is_not_evidence_sufficiency() -> None:
    est = estimate_att(farms(40, 4), DESIGN)  # ~20 farms per arm: above k=5, below the 30 floor
    assert est.status is Status.INSUFFICIENT_EVIDENCE and est.causal_claim is False
    assert est.att is None and "RAW_DIFFERENCE_IS_CONFOUNDED" in est.limitations


def test_t02_no_overlap() -> None:
    rows = []
    for i in range(40):
        rows.append(
            Obs(f"t{i}", True, 1500.0, "paddy", "IN-AP.guntur@2025", True, {"water": "high"})
        )
        rows.append(
            Obs(f"c{i}", False, 1000.0, "paddy", "IN-AP.guntur@2025", True, {"water": "low"})
        )
    est = estimate_att(rows, DESIGN)
    assert est.status is Status.NO_OVERLAP and est.causal_claim is False and est.att is None


def test_t02_other_crop_withdrawn_consent_and_counts() -> None:
    rows = farms(400, 5) + farms(50, 6, crop="chilli")
    rows = [
        Obs(r.farm_id, r.treated, r.outcome, r.crop, r.region, i % 10 != 0, r.strata, r.covariates)
        for i, r in enumerate(rows)
    ]
    est = estimate_att(rows, DESIGN, rounds=100)
    assert est.dropped_rows == {"CONSENT_WITHDRAWN": 45, "OTHER_POPULATION": 45}
    assert est.n_farms_treated + est.n_farms_control <= 360  # neither group is in the cohort


def test_t03_post_treatment_covariate_invalidates_design() -> None:
    bad = Design(
        question="q", crop="paddy", region="IN-AP.guntur@2025", time_zero=T0,
        declared_confounders=("water",),
        covariates=(CovariateSpec("soil_n_before", T0 - timedelta(days=30)),
                    CovariateSpec("yield_after", T0 + timedelta(days=100)),
                    CovariateSpec("measured_at_time_zero", T0)),
    )  # fmt: skip
    est = estimate_att(farms(400, 7), bad)
    assert est.status is Status.INVALID_DESIGN and est.att is None
    assert est.limitations == (
        "POST_TREATMENT_COVARIATE:yield_after",
        "POST_TREATMENT_COVARIATE:measured_at_time_zero",
    )


def test_t03_promotion_needs_both_reviewers_and_expires() -> None:
    est = estimate_att(farms(400, 8), DESIGN, covariate_names=("baseline",), rounds=100)
    exp = T0 + timedelta(days=180)
    assert approve(est, {"STATISTICIAN": "rev-1"}, exp) is None  # one reviewer is not enough
    assert approve(est, {"STATISTICIAN": "rev-1", "AGRONOMIST": ""}, exp) is None
    ok = approve(est, {"STATISTICIAN": "rev-1", "AGRONOMIST": "rev-2"}, exp)
    assert ok is not None
    assert approve(est, {"STATISTICIAN": "r1", "FARMER": "x"}, exp) is None  # wrong second role
    assert approve(est, {"STATISTICIAN": "same", "AGRONOMIST": "same"}, exp) is None  # one person
    assert runtime_visible(ok, T0 + timedelta(days=1)) and not runtime_visible(ok, exp)
    assert not runtime_visible(est, T0)  # a draft never reaches farmers
    weak = estimate_att(farms(400, 9, with_water=False), DESIGN, rounds=100)
    both = {"STATISTICIAN": "r1", "AGRONOMIST": "r2"}
    assert approve(weak, both, exp) is None  # a limited estimate cannot be promoted as causal


def test_t03_conflicting_evidence_is_shown_with_tiers_and_fit() -> None:
    items = [
        EvidenceItem("trial-1", Tier.TRIAL, +1, "paddy", "IN-AP.guntur@2025"),
        EvidenceItem("obs-1", Tier.OBSERVATIONAL_ASSOCIATION, -1, "paddy", "IN-TG.medak@2025"),
    ]
    out = summarize_evidence(items, "paddy", "IN-AP.guntur@2025")
    assert out["conflict"] is True and out["needs_reviewer"] is True
    assert out["items"] == [
        ("trial-1", "TRIAL", 1, True),
        ("obs-1", "OBSERVATIONAL_ASSOCIATION", -1, False),
    ]


def test_balance_not_assessed_or_no_confounders_is_never_a_causal_claim() -> None:
    no_cov = estimate_att(farms(400, 10), DESIGN, rounds=100)  # no covariates given to check
    assert "BALANCE_NOT_ASSESSED" in no_cov.limitations and no_cov.causal_claim is False
    assert no_cov.max_abs_smd is None
    no_conf = Design(
        question="q",
        crop="paddy",
        region="IN-AP.guntur@2025",
        time_zero=T0,
        declared_confounders=(),
    )
    est = estimate_att(farms(400, 11), no_conf, covariate_names=("baseline",), rounds=100)
    assert "NO_CONFOUNDERS_DECLARED" in est.limitations and est.causal_claim is False


def test_rows_missing_a_covariate_do_not_crash() -> None:
    rows = [
        Obs(
            r.farm_id,
            r.treated,
            r.outcome,
            r.crop,
            r.region,
            True,
            r.strata,
            {} if i % 2 else r.covariates,
        )
        for i, r in enumerate(farms(400, 12))
    ]
    est = estimate_att(rows, DESIGN, covariate_names=("baseline", "nonexistent"), rounds=100)
    assert est.status is Status.ESTIMATED and est.max_abs_smd is not None
