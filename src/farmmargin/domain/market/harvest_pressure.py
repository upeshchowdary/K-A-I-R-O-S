"""F08 regional harvest pressure (MASTER_SPEC §8 F08 steps 2-3; F08-T01, F08-T02).

`production_kg = area_ha x yield_kg_per_ha`; `harvest_week_kg = production x fraction_week`.
Rules:
- Harvest fractions are explicit: each is within 0..1 and the in-window fractions plus the
  out-of-window mass sum to exactly 1. Nothing is renormalised silently.
- Production is not market arrival. An arrival estimate exists only when an evidence-backed
  `arrival_share` (home use, storage, other markets and losses already removed) is given;
  without it the pressure is INSUFFICIENT_EVIDENCE, never "high" and never zero.
- Pressure ratio = expected_arrival / reference_arrival, only when the reference is positive and
  backed by at least `MIN_REFERENCE_SEASONS` seasons. A missing or zero reference is unknown,
  never zero.
- A ratio is only classified against reviewed thresholds. Without them the ratio is reported
  with `UNCALIBRATED`; 1.5x is not automatically HIGH_PRESSURE.
- Demand is never inferred from price or arrivals: `demand_unknown` stays true unless a verified
  demand figure is supplied by the caller.
- District totals reach the state total by summing sample-wise (coherent sample aggregation), not
  by adding quantiles.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import Decimal
from enum import StrEnum

MIN_REFERENCE_SEASONS = 3
_ONE = Decimal(1)
_ZERO = Decimal(0)


class PressureClass(StrEnum):
    HIGH_PRESSURE = "HIGH_PRESSURE"
    NORMAL_RANGE = "NORMAL_RANGE"
    LOW_PRESSURE = "LOW_PRESSURE"
    INSUFFICIENT_EVIDENCE = "INSUFFICIENT_EVIDENCE"


@dataclass(frozen=True, slots=True)
class PressureThresholds:
    """Reviewed, held-out-calibrated cut-offs on the pressure ratio (low < high)."""

    low: Decimal
    high: Decimal
    reviewed: bool

    def __post_init__(self) -> None:
        if not (_ZERO < self.low < self.high):
            raise ValueError("thresholds need 0 < low < high")


@dataclass(frozen=True, slots=True)
class HarvestSplit:
    production_kg: Decimal
    weekly_kg: dict[str, Decimal]
    out_of_window_kg: Decimal


@dataclass(frozen=True, slots=True)
class Pressure:
    classification: PressureClass
    ratio: Decimal | None
    reasons: tuple[str, ...]
    demand_unknown: bool


def production_kg(area_ha: Decimal, yield_kg_per_ha: Decimal) -> Decimal:
    if area_ha < _ZERO or yield_kg_per_ha < _ZERO:
        raise ValueError("area and yield must not be negative")
    return area_ha * yield_kg_per_ha


def split_harvest(
    production: Decimal,
    weekly_fraction: Mapping[str, Decimal],
    out_of_window_fraction: Decimal = _ZERO,
) -> HarvestSplit:
    if production < _ZERO:
        raise ValueError("production must not be negative")
    fractions = [*weekly_fraction.values(), out_of_window_fraction]
    if any(f < _ZERO or f > _ONE for f in fractions):
        raise ValueError("each harvest fraction must be within 0..1")
    if sum(fractions, _ZERO) != _ONE:
        raise ValueError("harvest fractions plus out-of-window mass must sum to exactly 1")
    return HarvestSplit(
        production_kg=production,
        weekly_kg={week: production * f for week, f in weekly_fraction.items()},
        out_of_window_kg=production * out_of_window_fraction,
    )


def aggregate_samples(units: Mapping[str, Sequence[Decimal]]) -> list[Decimal]:
    """Sum equally-indexed production samples across districts into the state samples."""
    if not units:
        raise ValueError("no units to aggregate")
    lengths = {len(samples) for samples in units.values()}
    if len(lengths) != 1 or 0 in lengths:
        raise ValueError("every unit needs the same non-zero number of samples")
    if any(s < _ZERO for samples in units.values() for s in samples):
        raise ValueError("production samples must not be negative")
    return [sum(draw, _ZERO) for draw in zip(*units.values(), strict=True)]


def pressure(
    expected_production_kg: Decimal,
    arrival_share: Decimal | None,
    reference_arrival_kg: Decimal | None,
    reference_seasons: int,
    thresholds: PressureThresholds | None,
    verified_demand_kg: Decimal | None = None,
) -> Pressure:
    """Classify expected arrivals against a same-season reference; abstain when unsupported."""
    demand_unknown = verified_demand_kg is None
    reasons: list[str] = []
    if arrival_share is None:
        reasons.append("ARRIVAL_SHARE_UNKNOWN")
    elif not (_ZERO <= arrival_share <= _ONE):
        raise ValueError("arrival_share must be within 0..1")
    if reference_arrival_kg is None:
        reasons.append("REFERENCE_ARRIVAL_MISSING")
    elif reference_arrival_kg <= _ZERO:
        reasons.append("REFERENCE_ARRIVAL_NOT_POSITIVE")
    if reference_seasons < MIN_REFERENCE_SEASONS:
        reasons.append(f"REFERENCE_SUPPORT_BELOW_{MIN_REFERENCE_SEASONS}_SEASONS")
    if reasons or arrival_share is None or reference_arrival_kg is None:
        return Pressure(PressureClass.INSUFFICIENT_EVIDENCE, None, tuple(reasons), demand_unknown)

    ratio = expected_production_kg * arrival_share / reference_arrival_kg
    if thresholds is None or not thresholds.reviewed:
        return Pressure(
            PressureClass.INSUFFICIENT_EVIDENCE, ratio, ("THRESHOLDS_UNCALIBRATED",), demand_unknown
        )
    if ratio >= thresholds.high:
        cls = PressureClass.HIGH_PRESSURE
    elif ratio <= thresholds.low:
        cls = PressureClass.LOW_PRESSURE
    else:
        cls = PressureClass.NORMAL_RANGE
    return Pressure(cls, ratio, (), demand_unknown)
