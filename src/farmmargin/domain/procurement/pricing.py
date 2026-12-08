"""F03 robust price cohort check (MASTER_SPEC §8 F03 step 4, M05; F03-T04).

A unit cost is compared only with observed prices for the same catalog product and canonical unit,
available at `as_of` (no look-ahead) and fresh. Robust statistics: median and MAD, modified z-score
0.6745 * (x - median) / MAD (Iglewicz and Hoaglin). With too few comparables, or no dispersion, the
result is INSUFFICIENT_EVIDENCE and nothing is flagged as fact. An alert means review, not fraud.
"""

from datetime import datetime, timedelta
from decimal import Decimal, localcontext
from typing import Literal

from pydantic import Field

from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel

PriceStatus = Literal[
    "INSUFFICIENT_EVIDENCE", "WITHIN_RANGE", "HIGH_PRICE_ALERT", "LOW_PRICE_REVIEW"
]


class PricePolicy(StrictModel):
    version: NonEmpty = "fm-price-cohort-provisional-2026-12"
    min_sample: int = Field(default=8, ge=5)
    freshness_days: int = Field(default=30, ge=1)
    z_threshold: ExactDecimal = Field(default=Decimal("3.5"), gt=0)


class PriceObservation(StrictModel):
    observation_id: NonEmpty
    product_id: NonEmpty
    unit: Literal["kg", "L"]
    unit_cost_inr: ExactDecimal = Field(gt=0)
    observed_at: UTCInstant
    available_at: UTCInstant
    kind: Literal["OBSERVED_PURCHASE", "OBSERVED_QUOTE"]


class PriceAssessment(StrictModel):
    status: PriceStatus
    policy_version: str
    sample_size: int
    median: Decimal | None = None
    mad: Decimal | None = None
    robust_z: Decimal | None = None
    reasons: tuple[str, ...] = ()


def _median(xs: list[Decimal]) -> Decimal:
    s = sorted(xs)
    n = len(s)
    with localcontext(WORK_CONTEXT):
        return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def assess_price(
    product_id: str,
    unit: str,
    unit_cost_inr: Decimal,
    observations: list[PriceObservation],
    as_of: datetime,
    policy: PricePolicy | None = None,
) -> PriceAssessment:
    pol = policy or PricePolicy()
    oldest = as_of - timedelta(days=pol.freshness_days)
    cohort = [
        o.unit_cost_inr
        for o in observations
        if o.product_id == product_id
        and o.unit == unit
        and o.available_at <= as_of
        and oldest <= o.observed_at <= as_of
    ]
    n = len(cohort)
    if n < pol.min_sample:
        return PriceAssessment(
            status="INSUFFICIENT_EVIDENCE",
            policy_version=pol.version,
            sample_size=n,
            reasons=(f"FEWER_THAN_{pol.min_sample}_FRESH_COMPARABLES",),
        )
    med = _median(cohort)
    with localcontext(WORK_CONTEXT):
        mad = _median([abs(x - med) for x in cohort])
    if mad == 0:
        return PriceAssessment(
            status="INSUFFICIENT_EVIDENCE",
            policy_version=pol.version,
            sample_size=n,
            median=med,
            mad=mad,
            reasons=("NO_PRICE_DISPERSION",),
        )
    with localcontext(WORK_CONTEXT):
        z = (Decimal("0.6745") * (unit_cost_inr - med) / mad).quantize(Decimal("1e-6"))
    status: PriceStatus = "WITHIN_RANGE"
    if z > pol.z_threshold:
        status = "HIGH_PRICE_ALERT"
    elif z < -pol.z_threshold:
        status = (
            "LOW_PRICE_REVIEW"  # unusually cheap: check identity, grade and expiry, not a saving
        )
    return PriceAssessment(
        status=status, policy_version=pol.version, sample_size=n, median=med, mad=mad, robust_z=z
    )
