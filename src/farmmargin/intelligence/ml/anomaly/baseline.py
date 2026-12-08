"""M05 expense and quote anomaly review score: robust cohort baseline (MASTER_SPEC §9.1 M05).

Pure and point-in-time. A recorded quote or expense line is compared with a cohort of comparable
delivered unit prices. It is a REVIEW score: a flag means a person should look at it, never that
anyone cheated. Nothing here is a registered or promoted model.

Comparable (every condition must hold):
- same product registration number and formulation, and the same region scope;
- the same canonical unit: paise per kg is never compared with paise per litre;
- verified net content per pack, within `max_pack_ratio` of the item's own pack (a 100 ml bottle is
  not priced like a 5 L can);
- observed within `window_days` of the item's own date, and recorded at or before `as_of`
  (anything recorded later cannot change the score);
- not the item itself and not from the item's own shop (a shop is not its own comparator);
- at most one reading per shop: that shop's latest comparable one, so one shop cannot dominate.

Delivered unit price = delivered total paise / (verified net content per pack x pack count), exact
via F03 `delivered_unit_cost` (18 INR places, i.e. 16 paise places), in paise per kg or per litre.

Score: robust z = (x - median) / (1.4826 x MAD). When MAD is 0 the inter-quartile range is used,
z = (x - median) / (IQR / 1.349) with inverted-CDF quartiles. When both are 0 (every shop charges
the same, e.g. a fixed MRP) the scale is median x `uniform_tolerance` / `z_threshold`, so the
bounds are median x (1 +/- tolerance). HIGH above the upper bound, LOW below the lower bound (the
lower bound is never below 0), otherwise WITHIN. Fewer than `min_cohort` shops abstains
(INSUFFICIENT_COHORT); an item without verified net content abstains (NOT_SCORABLE).
"""

from collections import Counter
from datetime import datetime, timedelta
from decimal import Decimal, localcontext
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.money import Money
from farmmargin.core.numeric import WORK_CONTEXT, ExactDecimal, StrictModel
from farmmargin.core.robust_stats import empirical_quantile, median, median_absolute_deviation
from farmmargin.core.units import NormalizedQuantity
from farmmargin.domain.procurement.quotes import delivered_unit_cost

ANOMALY_POLICY = "m05-cohort-baseline-2026-12"
MAD_TO_SIGMA = Decimal("1.4826")
IQR_TO_SIGMA = Decimal("1.349")
_Q1, _Q3 = Decimal("0.25"), Decimal("0.75")
_Z_PLACES = Decimal("1e-6")

ReviewStatus = Literal["HIGH", "LOW", "WITHIN", "INSUFFICIENT_COHORT", "NOT_SCORABLE"]
ABSTAIN: frozenset[str] = frozenset({"INSUFFICIENT_COHORT", "NOT_SCORABLE"})
FLAGGED: frozenset[str] = frozenset({"HIGH", "LOW"})
ScaleMethod = Literal["MAD", "IQR", "UNIFORM"]
PriceUnit = Literal["paise/kg", "paise/L"]
REVIEW_DISCLAIMER = "This is a review score, not a finding of fraud or overcharging."


class AnomalyPolicy(StrictModel):
    version: NonEmpty = ANOMALY_POLICY
    min_cohort: int = Field(default=5, ge=5)
    window_days: int = Field(default=30, ge=1, le=366)
    max_pack_ratio: ExactDecimal = Field(default=Decimal(2), ge=1)
    z_threshold: ExactDecimal = Field(default=Decimal("3.5"), gt=0)
    uniform_tolerance: ExactDecimal = Field(default=Decimal("0.01"), gt=0, lt=1)


class PricedItem(StrictModel):
    """A recorded quote or expense line with a delivered total (goods, tax, fees, delivery,
    less discount). An unpriced quote is not an item: an unknown price is never zero."""

    item_id: NonEmpty
    kind: Literal["QUOTE", "EXPENSE"]
    registration_no: NonEmpty
    formulation: NonEmpty
    region_id: NonEmpty
    shop_id: NonEmpty
    observed_at: UTCInstant  # quote or bill date
    recorded_at: UTCInstant  # when the system knew it
    pack_net_content: NormalizedQuantity
    net_content_verified: bool
    pack_count: int = Field(ge=1)
    delivered_total_paise: int = Field(gt=0, le=2**63 - 1)

    @model_validator(mode="after")
    def comparable_quantity(self) -> "PricedItem":
        if self.pack_net_content.unit not in ("kg", "L") or self.pack_net_content.value <= 0:
            raise ValueError("Pack net content must be a positive mass (kg) or volume (L)")
        if self.observed_at > self.recorded_at:
            raise ValueError("An item cannot be observed after it was recorded")
        return self

    @property
    def unit(self) -> PriceUnit:
        return "paise/kg" if self.pack_net_content.unit == "kg" else "paise/L"

    def unit_price_paise(self) -> Decimal:
        inr = delivered_unit_cost(
            Money(amount_paise=self.delivered_total_paise), self.pack_net_content, self.pack_count
        )
        with localcontext(WORK_CONTEXT):
            return inr * 100


Exclusion = Literal[
    "UNIT_MISMATCH",
    "UNVERIFIED_NET_CONTENT",
    "PACK_SIZE_NOT_COMPARABLE",
    "OUTSIDE_WINDOW",
    "SAME_SHOP_AS_ITEM",
    "SUPERSEDED_BY_SHOP_LATEST",
]
_EXCLUSION_ORDER: tuple[Exclusion, ...] = (
    "UNIT_MISMATCH",
    "UNVERIFIED_NET_CONTENT",
    "PACK_SIZE_NOT_COMPARABLE",
    "OUTSIDE_WINDOW",
    "SAME_SHOP_AS_ITEM",
    "SUPERSEDED_BY_SHOP_LATEST",
)


class ExcludedCount(StrictModel):
    reason: Exclusion
    count: int = Field(ge=1)


class AnomalyReview(StrictModel):
    item_id: str
    kind: Literal["QUOTE", "EXPENSE"]
    status: ReviewStatus
    message: str
    as_of: UTCInstant
    policy_version: str
    registry_status: Literal["UNREGISTERED_BASELINE"] = "UNREGISTERED_BASELINE"
    unit: PriceUnit
    unit_price_paise: Decimal | None
    cohort_size: int
    cohort_sha256: str | None
    median_paise: Decimal | None = None
    scale_method: ScaleMethod | None = None
    mad_paise: Decimal | None = None
    iqr_paise: Decimal | None = None
    robust_z: Decimal | None = None
    lower_bound_paise: Decimal | None = None
    upper_bound_paise: Decimal | None = None
    excluded: tuple[ExcludedCount, ...] = ()
    reasons: tuple[str, ...] = ()
    inputs_sha256: str


def _known(item: PricedItem, as_of: datetime) -> bool:
    return item.recorded_at <= as_of


def _same_scope(a: PricedItem, b: PricedItem) -> bool:
    return (a.registration_no, a.formulation, a.region_id) == (
        b.registration_no,
        b.formulation,
        b.region_id,
    )


def _exclusion(
    item: PricedItem, other: PricedItem, window: timedelta, ratio: Decimal
) -> Exclusion | None:
    if other.pack_net_content.unit != item.pack_net_content.unit:
        return "UNIT_MISMATCH"
    if not other.net_content_verified:
        return "UNVERIFIED_NET_CONTENT"
    mine, theirs = item.pack_net_content.value, other.pack_net_content.value
    with localcontext(WORK_CONTEXT):
        if theirs * ratio < mine or theirs > mine * ratio:
            return "PACK_SIZE_NOT_COMPARABLE"
    if abs(other.observed_at - item.observed_at) > window:
        return "OUTSIDE_WINDOW"
    if other.shop_id == item.shop_id:
        return "SAME_SHOP_AS_ITEM"
    return None


def comparable_cohort(
    item: PricedItem,
    history: list[PricedItem],
    as_of: datetime,
    policy: AnomalyPolicy | None = None,
) -> tuple[list[PricedItem], tuple[ExcludedCount, ...]]:
    """The item's cohort known at `as_of` (one latest reading per shop) and exclusion counts over
    same-scope known items. Items outside the scope or recorded later are not counted at all."""
    pol = policy or AnomalyPolicy()
    window = timedelta(days=pol.window_days)
    excluded: Counter[Exclusion] = Counter()
    latest: dict[str, PricedItem] = {}
    seen: set[str] = set()
    for other in history:
        if other.item_id == item.item_id or not _known(other, as_of):
            continue
        if not _same_scope(item, other):
            continue
        if other.item_id in seen:
            raise ValueError(f"Duplicate item_id in history: {other.item_id}")
        seen.add(other.item_id)
        reason = _exclusion(item, other, window, pol.max_pack_ratio)
        if reason is not None:
            excluded[reason] += 1
            continue
        key = (other.observed_at, other.recorded_at, other.item_id)
        held = latest.get(other.shop_id)
        if held is None:
            latest[other.shop_id] = other
        else:
            excluded["SUPERSEDED_BY_SHOP_LATEST"] += 1
            if key > (held.observed_at, held.recorded_at, held.item_id):
                latest[other.shop_id] = other
    cohort = sorted(latest.values(), key=lambda o: o.item_id)
    counts = tuple(
        ExcludedCount(reason=r, count=excluded[r]) for r in _EXCLUSION_ORDER if excluded[r]
    )
    return cohort, counts


def _inr(paise: Decimal, unit: PriceUnit) -> str:
    with localcontext(WORK_CONTEXT):
        rupees = (paise / 100).quantize(Decimal("0.01"))
    return f"INR {rupees}/{unit.split('/')[1]}"


class _Basis(StrictModel):
    unit_price_paise: Decimal
    median_paise: Decimal
    lower_bound_paise: Decimal
    upper_bound_paise: Decimal


def _message(
    status: ReviewStatus, unit: PriceUnit, n: int, basis: _Basis | None, pol: AnomalyPolicy
) -> str:
    if status == "NOT_SCORABLE":
        return (
            "Not scored: the pack's net content is not verified, so a unit price cannot be "
            f"compared. Whether this price needs review is unknown. {REVIEW_DISCLAIMER}"
        )
    if status == "INSUFFICIENT_COHORT" or basis is None:
        return (
            f"Not scored: only {n} comparable shop(s), at least {pol.min_cohort} are needed. "
            f"Whether this price needs review is unknown. {REVIEW_DISCLAIMER}"
        )
    x = _inr(basis.unit_price_paise, unit)
    where = (
        f"comparable range {_inr(basis.lower_bound_paise, unit)} to "
        f"{_inr(basis.upper_bound_paise, unit)} (median {_inr(basis.median_paise, unit)}, "
        f"{n} shops in the same region within {pol.window_days} days)"
    )
    if status == "HIGH":
        return f"Needs review: delivered price {x} is above the {where}. {REVIEW_DISCLAIMER}"
    if status == "LOW":
        return (
            f"Needs review: delivered price {x} is below the {where}. Check product identity, "
            f"label, pack and expiry before treating it as a saving. {REVIEW_DISCLAIMER}"
        )
    return (
        f"Within the {where}; no review flag, not a guarantee of a fair price. {REVIEW_DISCLAIMER}"
    )


def score_item(
    item: PricedItem,
    history: list[PricedItem],
    as_of: datetime,
    policy: AnomalyPolicy | None = None,
) -> AnomalyReview:
    """Review score for one recorded item using only what was recorded by `as_of`."""
    pol = policy or AnomalyPolicy()
    if not _known(item, as_of):
        raise ValueError("Cannot score an item before it was recorded")
    cohort, excluded = comparable_cohort(item, history, as_of, pol)
    n = len(cohort)
    base = AnomalyReview(
        item_id=item.item_id,
        kind=item.kind,
        status="NOT_SCORABLE",
        message=_message("NOT_SCORABLE", item.unit, n, None, pol),
        as_of=as_of,
        policy_version=pol.version,
        unit=item.unit,
        unit_price_paise=None,
        cohort_size=n,
        cohort_sha256=canonical_hash([o.item_id for o in cohort]) if cohort else None,
        excluded=excluded,
        reasons=("UNVERIFIED_NET_CONTENT",),
        inputs_sha256=canonical_hash(
            {"policy": pol, "as_of": as_of, "item": item, "cohort": cohort}
        ),
    )
    if not item.net_content_verified:
        return base
    x = item.unit_price_paise()
    if n < pol.min_cohort:
        return AnomalyReview.model_validate(
            base.model_dump()
            | dict(
                status="INSUFFICIENT_COHORT",
                message=_message("INSUFFICIENT_COHORT", item.unit, n, None, pol),
                unit_price_paise=x,
                reasons=(f"FEWER_THAN_{pol.min_cohort}_COMPARABLE_SHOPS",),
            )
        )
    prices = [o.unit_price_paise() for o in cohort]
    med = median(prices)
    mad = median_absolute_deviation(prices, med)
    method: ScaleMethod
    reasons: list[str] = []
    with localcontext(WORK_CONTEXT):
        iqr = empirical_quantile(prices, _Q3) - empirical_quantile(prices, _Q1)
        if mad > 0:
            method, scale = "MAD", MAD_TO_SIGMA * mad
            half_width = pol.z_threshold * scale
        elif iqr > 0:
            method, scale = "IQR", iqr / IQR_TO_SIGMA
            half_width = pol.z_threshold * scale
            reasons.append("MAD_ZERO_IQR_USED")
        else:  # bounds exactly median x (1 +/- tolerance); z on the same footing
            method, half_width = "UNIFORM", med * pol.uniform_tolerance
            scale = half_width / pol.z_threshold
            reasons.append("UNIFORM_COHORT_PRICE")
        z = ((x - med) / scale).quantize(_Z_PLACES)
        upper = med + half_width
        lower = max(Decimal(0), med - half_width)
    status: ReviewStatus = "WITHIN"
    if x > upper:
        status = "HIGH"
        reasons.append("ABOVE_UPPER_BOUND")
    elif x < lower:
        status = "LOW"
        reasons.append("BELOW_LOWER_BOUND")
    basis = _Basis(
        unit_price_paise=x, median_paise=med, lower_bound_paise=lower, upper_bound_paise=upper
    )
    return AnomalyReview.model_validate(
        base.model_dump()
        | dict(
            status=status,
            message=_message(status, item.unit, n, basis, pol),
            unit_price_paise=x,
            median_paise=med,
            scale_method=method,
            mad_paise=mad,
            iqr_paise=iqr,
            robust_z=z,
            lower_bound_paise=lower,
            upper_bound_paise=upper,
            reasons=tuple(reasons),
        )
    )
