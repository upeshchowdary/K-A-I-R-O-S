"""F06 offline cohort estimate (MASTER_SPEC §8 F06 steps 2-4; F06-T01, F06-T02, F06-T03).

An estimate is a descriptive or adjusted comparison of consenting farms, never advice on its own.
Gate order (each step can only make the answer weaker):
1. Design check: a covariate measured at or after time zero (a post-treatment feature) invalidates
   the design. Nothing is estimated from an invalid design.
2. Rows are dropped, and counted, when consent was withdrawn or crop/region do not match the
   question. Nobody outside the stated population is ever pooled in.
3. Privacy floor: fewer than `privacy_k` distinct farms in either arm => SUPPRESSED, with no
   numbers at all (the cohort could identify someone). Privacy is NOT evidence sufficiency.
4. Statistical floor: fewer than `min_farms_per_arm` farms in an arm => INSUFFICIENT_EVIDENCE: only a
   labelled raw (confounded) difference is shown, never a causal claim.
5. Overlap: only strata holding both arms are comparable; none => NO_OVERLAP.
6. Estimate: ATT by exact stratification on the declared discrete confounders (controls reweighted
   to the treated stratum mix), clustered-by-farm bootstrap interval with a fixed seed, standardized
   mean differences, effective sample size and the share of treated farms dropped for non-overlap.
A causal claim is allowed only when every declared confounder was measured, balance holds
(|SMD| below the threshold), the interval exists and nothing material was dropped. Even then the
estimate stays DRAFT; it reaches farmers only after BOTH an agronomist and a statistician sign
off, and only until it expires. A missing confounder is a stated limitation, never certainty.
"""

import random
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import datetime
from enum import StrEnum
from math import sqrt

PRIVACY_K = 5
MIN_FARMS_PER_ARM = 30
MAX_ABS_SMD = 0.1
MAX_DROPPED_TREATED_SHARE = 0.2
BOOTSTRAP_ROUNDS = 400
REQUIRED_ROLES = frozenset({"AGRONOMIST", "STATISTICIAN"})


class Status(StrEnum):
    ESTIMATED = "ESTIMATED"
    SUPPRESSED = "SUPPRESSED"
    INSUFFICIENT_EVIDENCE = "INSUFFICIENT_EVIDENCE"
    NO_OVERLAP = "NO_OVERLAP"
    INVALID_DESIGN = "INVALID_DESIGN"


class Tier(StrEnum):
    FARMER_REPORT = "FARMER_REPORT"
    OBSERVATIONAL_ASSOCIATION = "OBSERVATIONAL_ASSOCIATION"
    ADJUSTED_ESTIMATE = "ADJUSTED_ESTIMATE"
    TRIAL = "TRIAL"


TIER_RANK = {
    Tier.FARMER_REPORT: 0,
    Tier.OBSERVATIONAL_ASSOCIATION: 1,
    Tier.ADJUSTED_ESTIMATE: 2,
    Tier.TRIAL: 3,
}


@dataclass(frozen=True)
class CovariateSpec:
    name: str
    measured_at: datetime  # when this feature was measured; must be strictly before time zero


@dataclass(frozen=True)
class Design:
    question: str
    crop: str
    region: str
    time_zero: datetime
    declared_confounders: tuple[str, ...]  # discrete, pre-treatment; each must be a stratum key
    covariates: tuple[CovariateSpec, ...] = ()


@dataclass(frozen=True)
class Obs:
    farm_id: str
    treated: bool
    outcome: float  # e.g. net margin per ha; units fixed by the question
    crop: str
    region: str
    consent_active: bool
    strata: Mapping[str, str]  # measured discrete confounders
    covariates: Mapping[str, float] | None = None


@dataclass(frozen=True)
class CohortEstimate:
    status: Status
    tier: Tier
    causal_claim: bool
    limitations: tuple[str, ...]
    n_farms_treated: int = 0
    n_farms_control: int = 0
    att: float | None = None
    ci_low: float | None = None
    ci_high: float | None = None
    raw_difference: float | None = None  # confounded; shown only when labelled as such
    ess_control: float | None = None
    max_abs_smd: float | None = None
    dropped_treated_share: float | None = None
    dropped_rows: Mapping[str, int] | None = None
    approved_by: Mapping[str, str] | None = None  # role -> reviewer ref
    expires_at: datetime | None = None


def _mean(xs: Sequence[float]) -> float:
    return sum(xs) / len(xs)


def _design_problems(design: Design) -> list[str]:
    return [
        f"POST_TREATMENT_COVARIATE:{c.name}"
        for c in design.covariates
        if c.measured_at >= design.time_zero
    ]


def _att(rows: Sequence[Obs], keys: Sequence[str]) -> float | None:
    cells: dict[tuple[str, ...], tuple[list[float], list[float]]] = defaultdict(lambda: ([], []))
    for r in rows:
        cells[tuple(r.strata[k] for k in keys)][0 if r.treated else 1].append(r.outcome)
    num = den = 0.0
    for treated, control in cells.values():
        if treated and control:
            num += len(treated) * (_mean(treated) - _mean(control))
            den += len(treated)
    return num / den if den else None


def _control_weights(rows: Sequence[Obs], keys: Sequence[str]) -> dict[int, float]:
    cells: dict[tuple[str, ...], tuple[list[int], list[int]]] = defaultdict(lambda: ([], []))
    for i, r in enumerate(rows):
        cells[tuple(r.strata[k] for k in keys)][0 if r.treated else 1].append(i)
    w: dict[int, float] = {}
    for treated, control in cells.values():
        if treated and control:
            for i in control:
                w[i] = len(treated) / len(control)
    return w


def _smd(rows: Sequence[Obs], weights: Mapping[int, float], names: Sequence[str]) -> float | None:
    """Worst |SMD| over the covariates that could be assessed; None when none could."""
    worst: float | None = None
    for name in names:
        t = [
            r.covariates[name] for r in rows if r.treated and r.covariates and name in r.covariates
        ]
        c = [
            (r.covariates[name], weights[i])
            for i, r in enumerate(rows)
            if i in weights and r.covariates and name in r.covariates
        ]
        if len(t) < 2 or len(c) < 2:
            continue
        wsum = sum(w for _, w in c)
        mc = sum(x * w for x, w in c) / wsum
        vc = sum(w * (x - mc) ** 2 for x, w in c) / wsum
        mt = _mean(t)
        vt = sum((x - mt) ** 2 for x in t) / (len(t) - 1)
        pooled = sqrt((vt + vc) / 2)
        value = abs(mt - mc) / pooled if pooled else 0.0
        worst = value if worst is None else max(worst, value)
    return worst


def estimate_att(
    obs: Sequence[Obs],
    design: Design,
    *,
    privacy_k: int = PRIVACY_K,
    min_farms_per_arm: int = MIN_FARMS_PER_ARM,
    covariate_names: Sequence[str] = (),
    seed: int = 20261210,
    rounds: int = BOOTSTRAP_ROUNDS,
) -> CohortEstimate:
    problems = _design_problems(design)
    if problems:
        return CohortEstimate(
            Status.INVALID_DESIGN, Tier.OBSERVATIONAL_ASSOCIATION, False, tuple(problems)
        )
    dropped = {"CONSENT_WITHDRAWN": 0, "OTHER_POPULATION": 0}
    rows: list[Obs] = []
    for r in obs:
        if not r.consent_active:
            dropped["CONSENT_WITHDRAWN"] += 1
        elif (r.crop, r.region) != (design.crop, design.region):
            dropped["OTHER_POPULATION"] += 1
        else:
            rows.append(r)
    farms_t = {r.farm_id for r in rows if r.treated}
    farms_c = {r.farm_id for r in rows if not r.treated}
    n_t, n_c = len(farms_t), len(farms_c)
    if min(n_t, n_c) < privacy_k:
        # counts are withheld too: a tiny arm must not be inferable
        return CohortEstimate(
            Status.SUPPRESSED, Tier.OBSERVATIONAL_ASSOCIATION, False,
            ("COHORT_BELOW_PRIVACY_FLOOR",), dropped_rows=dropped,
        )  # fmt: skip
    keys = [k for k in design.declared_confounders if all(k in r.strata for r in rows)]
    missing = tuple(f"MISSING_CONFOUNDER:{k}" for k in design.declared_confounders if k not in keys)
    raw = _mean([r.outcome for r in rows if r.treated]) - _mean(
        [r.outcome for r in rows if not r.treated]
    )
    if min(n_t, n_c) < min_farms_per_arm:
        return CohortEstimate(
            Status.INSUFFICIENT_EVIDENCE, Tier.OBSERVATIONAL_ASSOCIATION, False,
            ("BELOW_STATISTICAL_FLOOR", "RAW_DIFFERENCE_IS_CONFOUNDED", *missing),
            raw_difference=raw, n_farms_treated=n_t, n_farms_control=n_c, dropped_rows=dropped,
        )  # fmt: skip
    att = _att(rows, keys)
    if att is None:
        return CohortEstimate(
            Status.NO_OVERLAP, Tier.OBSERVATIONAL_ASSOCIATION, False,
            ("NO_TREATED_CONTROL_OVERLAP",), raw_difference=raw, n_farms_treated=n_t, n_farms_control=n_c, dropped_rows=dropped,
        )  # fmt: skip
    weights = _control_weights(rows, keys)
    treated_kept = sum(1 for i, r in enumerate(rows) if r.treated and _has_control(rows, keys, r))
    n_treated_rows = sum(1 for r in rows if r.treated)
    dropped_share = 1 - treated_kept / n_treated_rows
    sw = sum(weights.values())
    ess = sw * sw / sum(w * w for w in weights.values())
    smd = _smd(rows, weights, covariate_names)
    ci = _bootstrap_ci(rows, keys, seed, rounds)
    limits = list(missing)
    if not design.declared_confounders:
        limits.append("NO_CONFOUNDERS_DECLARED")
    if smd is None:
        limits.append("BALANCE_NOT_ASSESSED")
    elif smd >= MAX_ABS_SMD:
        limits.append("COVARIATE_IMBALANCE")
    if dropped_share > MAX_DROPPED_TREATED_SHARE:
        limits.append("TARGET_POPULATION_CHANGED_BY_NON_OVERLAP")
    if ci is None:
        limits.append("INTERVAL_UNAVAILABLE")
    claim = not limits
    return CohortEstimate(
        Status.ESTIMATED,
        Tier.ADJUSTED_ESTIMATE if claim else Tier.OBSERVATIONAL_ASSOCIATION,
        claim, tuple(limits), att=att,
        ci_low=ci[0] if ci else None, ci_high=ci[1] if ci else None, raw_difference=raw,
        ess_control=ess, max_abs_smd=smd, dropped_treated_share=dropped_share, n_farms_treated=n_t, n_farms_control=n_c, dropped_rows=dropped,
    )  # fmt: skip


def _has_control(rows: Sequence[Obs], keys: Sequence[str], row: Obs) -> bool:
    cell = tuple(row.strata[k] for k in keys)
    return any(not r.treated and tuple(r.strata[k] for k in keys) == cell for r in rows)


def _bootstrap_ci(
    rows: Sequence[Obs], keys: Sequence[str], seed: int, rounds: int
) -> tuple[float, float] | None:
    by_farm: dict[str, list[Obs]] = defaultdict(list)
    for r in rows:
        by_farm[r.farm_id].append(r)
    farms = sorted(by_farm)
    rng = random.Random(seed)
    stats: list[float] = []
    for _ in range(rounds):
        sample = [r for f in (rng.choice(farms) for _ in farms) for r in by_farm[f]]
        a = _att(sample, keys)
        if a is not None:
            stats.append(a)
    if len(stats) < rounds * 0.9:
        return None
    stats.sort()
    return stats[int(0.025 * len(stats))], stats[min(len(stats) - 1, int(0.975 * len(stats)))]


def approve(
    est: CohortEstimate, signoffs: Mapping[str, str], expires_at: datetime
) -> CohortEstimate | None:
    """Promote a causal-claim estimate. Needs an agronomist AND a statistician; else None."""
    if est.status is not Status.ESTIMATED or not est.causal_claim:
        return None
    if not set(signoffs) >= REQUIRED_ROLES or any(not signoffs[r] for r in REQUIRED_ROLES):
        return None
    if len({signoffs[r] for r in REQUIRED_ROLES}) < len(REQUIRED_ROLES):
        return None  # one person cannot sign both roles
    return replace(est, approved_by=dict(signoffs), expires_at=expires_at)


def runtime_visible(est: CohortEstimate, now: datetime) -> bool:
    return bool(est.approved_by) and est.expires_at is not None and now < est.expires_at


@dataclass(frozen=True)
class EvidenceItem:
    source_id: str
    tier: Tier
    effect_sign: int  # -1, 0, +1 on the stated outcome
    crop: str
    region: str


def summarize_evidence(items: Sequence[EvidenceItem], crop: str, region: str) -> dict[str, object]:
    """Show conflicting evidence with its tier and fit; never pick a winner silently."""
    ordered = sorted(items, key=lambda i: (-TIER_RANK[i.tier], i.source_id))
    signs = {i.effect_sign for i in items if i.effect_sign != 0}
    return {
        "items": [
            (i.source_id, i.tier.value, i.effect_sign, (i.crop, i.region) == (crop, region))
            for i in ordered
        ],
        "conflict": len(signs) > 1,
        "needs_reviewer": len(signs) > 1,
    }
