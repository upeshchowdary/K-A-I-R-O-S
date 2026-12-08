"""F03 robust price cohort check (MASTER_SPEC §8 F03 step 4, M05; F03-T04).

A unit cost is compared only with observed prices for the same catalog product and canonical unit,
available at `as_of` (no look-ahead) and fresh. The caller matches pack size and payment terms.
- Only a source's latest price counts (a shop that revised its price is one reading, not two), and
  one contributor (a person, however many farms) adds at most `max_per_contributor` readings, so a single farmer cannot
  make the cohort. Fewer than `min_contributors` people is INSUFFICIENT_EVIDENCE (privacy floor 5,
  MASTER_SPEC §8 F05 step 4), as is fewer than `min_sample` readings.
- Robust statistics: median and MAD, modified z-score 0.6745 * (x - median) / MAD (Iglewicz and
  Hoaglin). When more than half the readings are equal (MAD 0) the mean absolute deviation is used,
  z = (x - median) / (1.253314 * MeanAD). When every reading is equal (a government-fixed MRP such
  as urea), a price more than `uniform_tolerance` above it is an alert: that is overcharging.
- An alert means review, not fraud. Only the cohort's digest is kept, never other farms' records.
"""

from collections import defaultdict
from datetime import datetime, timedelta
from decimal import Decimal, localcontext
from typing import Literal

from pydantic import Field

from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel

PriceStatus = Literal[
    "INSUFFICIENT_EVIDENCE", "WITHIN_RANGE", "HIGH_PRICE_ALERT", "LOW_PRICE_REVIEW"
]


class PricePolicy(StrictModel):
    version: NonEmpty = "fm-price-cohort-provisional-2026-12b"
    min_sample: int = Field(default=8, ge=5)
    min_contributors: int = Field(default=5, ge=5)
    max_per_contributor: int = Field(default=3, ge=1)
    uniform_tolerance: ExactDecimal = Field(default=Decimal("0.01"), gt=0, lt=1)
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
    contributor: NonEmpty  # opaque key of the person who recorded it
    source_key: NonEmpty  # the shop, as that farm names it


class PriceAssessment(StrictModel):
    status: PriceStatus
    policy_version: str
    sample_size: int
    contributors: int = 0
    cohort_sha256: str | None = None
    median: Decimal | None = None
    mad: Decimal | None = None
    robust_z: Decimal | None = None
    reasons: tuple[str, ...] = ()


def _median(xs: list[Decimal]) -> Decimal:
    s = sorted(xs)
    n = len(s)
    with localcontext(WORK_CONTEXT):
        return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def _cohort(
    product_id: str,
    unit: str,
    observations: list[PriceObservation],
    as_of: datetime,
    pol: PricePolicy,
) -> list[PriceObservation]:
    oldest = as_of - timedelta(days=pol.freshness_days)
    fresh = sorted(
        (
            o
            for o in observations
            if o.product_id == product_id
            and o.unit == unit
            and o.available_at <= as_of
            and oldest <= o.observed_at <= as_of
        ),
        key=lambda o: (o.observed_at, o.available_at, o.observation_id),
    )
    latest = {(o.contributor, o.source_key): o for o in fresh}  # sorted: the last one wins
    per: dict[str, list[PriceObservation]] = defaultdict(list)
    for o in sorted(
        latest.values(), key=lambda o: (o.observed_at, o.available_at, o.observation_id)
    ):
        per[o.contributor].append(o)
    return [o for readings in per.values() for o in readings[-pol.max_per_contributor :]]


def assess_price(
    product_id: str,
    unit: str,
    unit_cost_inr: Decimal,
    observations: list[PriceObservation],
    as_of: datetime,
    policy: PricePolicy | None = None,
) -> PriceAssessment:
    pol = policy or PricePolicy()
    chosen = _cohort(product_id, unit, observations, as_of, pol)
    cohort = [o.unit_cost_inr for o in chosen]
    n = len(cohort)
    farms = len({o.contributor for o in chosen})
    digest = canonical_hash(sorted(o.observation_id for o in chosen)) if chosen else None
    base = PriceAssessment(
        status="INSUFFICIENT_EVIDENCE",
        policy_version=pol.version,
        sample_size=n,
        contributors=farms,
        cohort_sha256=digest,
    )
    short = [f"FEWER_THAN_{pol.min_sample}_FRESH_COMPARABLES"] if n < pol.min_sample else []
    if farms < pol.min_contributors:
        short.append(f"FEWER_THAN_{pol.min_contributors}_CONTRIBUTORS")
    if short:
        return base.model_copy(update=dict(reasons=tuple(short)))
    med = _median(cohort)
    reasons: tuple[str, ...] = ()
    z: Decimal | None = None
    gap = Decimal(0)
    with localcontext(WORK_CONTEXT):
        mad = _median([abs(x - med) for x in cohort])
        mean_ad = sum((abs(x - med) for x in cohort), Decimal(0)) / n
        if mad > 0:
            z = Decimal("0.6745") * (unit_cost_inr - med) / mad
        elif mean_ad > 0:
            z = (unit_cost_inr - med) / (Decimal("1.253314") * mean_ad)
            reasons = ("MEAN_ABSOLUTE_DEVIATION_USED",)
        else:
            gap = (unit_cost_inr - med) / med
            reasons = ("UNIFORM_COHORT_PRICE",)
    status: PriceStatus = "WITHIN_RANGE"
    if z is not None:
        z = z.quantize(Decimal("1e-6"))
        high, low = z > pol.z_threshold, z < -pol.z_threshold
    else:
        high, low = gap > pol.uniform_tolerance, gap < -pol.uniform_tolerance
    if high:
        status = "HIGH_PRICE_ALERT"
    elif low:
        status = (
            "LOW_PRICE_REVIEW"  # unusually cheap: check identity, grade and expiry, not a saving
        )
    return base.model_copy(
        update=dict(status=status, median=med, mad=mad, robust_z=z, reasons=reasons)
    )
