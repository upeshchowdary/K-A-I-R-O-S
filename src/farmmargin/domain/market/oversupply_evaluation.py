"""F08 oversupply evaluation: seasonal baselines, honest backtest and abstaining classifier.

MASTER_SPEC §8 F08 must not claim oversupply from production alone. This module measures whether
a high regional production anomaly has historically preceded a below-baseline post-harvest price,
and only lets a live assessment say OVERSUPPLY_RISK_ELEVATED when that track record exists.

Rules (pure; no I/O, no state constants):
- Region ids are district *versions* (`<district_id>@<era>`), so a baseline never mixes eras.
  Rows the caller could not resolve to one version (e.g. a crop year straddling a boundary change)
  arrive as `UnresolvedRow` and are counted in coverage, never merged.
- Baselines are expanding-window and strictly prior: a season is compared only with earlier
  seasons of the same region version, crop and season kind. Later seasons never leak in.
  At least `MIN_REFERENCE_SEASONS` prior seasons are needed, else INSUFFICIENT_EVIDENCE.
- Anomalies are ratios to the prior *median* (3-6 reference points do not support a z-score).
- Missing is never zero and gaps are never filled: an absent season or price day is skipped and
  only reduces support. A reported zero production stays zero.
- Prices are nominal INR/kg modal prices. NO deflation is applied (documented in every report):
  general inflation pushes later seasons above an older baseline, biasing the backtest against
  detecting price falls.
- Prices are attributed to a region only through the market's district as resolved for that
  day (the caller supplies `region_id` per observation); crops only through a reviewed map.
- No arrival quantities exist in the price source, so every result carries ARRIVALS_UNAVAILABLE
  and its confidence is capped at LOW.
- Thresholds are fixed in `THRESHOLDS` (versioned) before any outcome is computed and are copied
  into every report. They are not tuned on the backtest.
"""

from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_EVEN, Decimal
from enum import StrEnum
from itertools import pairwise
from statistics import median
from typing import Any

from farmmargin.domain.agronomy.profiles import SeasonWindow
from farmmargin.domain.market.harvest_pressure import MIN_REFERENCE_SEASONS
from farmmargin.domain.market.stats_mapping import (
    SeasonKind,
    basis_review_reason,
    crop_year_window,
    granularity_conflicts,
)

_ZERO = Decimal(0)
_RATE = Decimal("0.0001")
PRICE_DEFLATION = "NONE: nominal INR/kg modal prices; no deflator applied"


class OversupplyResult(StrEnum):
    OVERSUPPLY_RISK_ELEVATED = "OVERSUPPLY_RISK_ELEVATED"
    NOT_ELEVATED = "NOT_ELEVATED"
    INSUFFICIENT_EVIDENCE = "INSUFFICIENT_EVIDENCE"


class Reason(StrEnum):
    MISSING_SEASONS = "MISSING_SEASONS"  # < MIN_REFERENCE_SEASONS prior production seasons
    TARGET_PRODUCTION_MISSING = "TARGET_PRODUCTION_MISSING"
    PRODUCTION_CONFLICT = "PRODUCTION_CONFLICT"  # two different values for one key
    PRODUCTION_BASELINE_NOT_POSITIVE = "PRODUCTION_BASELINE_NOT_POSITIVE"
    GRANULARITY_CONFLICT = "GRANULARITY_CONFLICT"  # WHOLE_YEAR mixed with seasonal rows
    ERA_STRADDLE = "ERA_STRADDLE"
    REGION_UNRESOLVED = "REGION_UNRESOLVED"
    UNIT_BLOCKED_CROP = "UNIT_BLOCKED_CROP"
    CROP_NOT_MAPPED = "CROP_NOT_MAPPED"  # no reviewed crop alias
    HARVEST_WINDOW_MISSING = "HARVEST_WINDOW_MISSING"  # no reviewed harvest window
    NO_MAPPED_MARKET = "NO_MAPPED_MARKET"  # no market resolves to this region version
    NO_PRICE_DAYS = "NO_PRICE_DAYS"  # markets exist, no priced day in the target window
    PRICE_DAYS_BELOW_MIN = "PRICE_DAYS_BELOW_MIN"
    PRICE_BASELINE_BELOW_MIN_SEASONS = "PRICE_BASELINE_BELOW_MIN_SEASONS"
    PRICE_BASELINE_NOT_POSITIVE = "PRICE_BASELINE_NOT_POSITIVE"
    BACKTEST_EVIDENCE_INSUFFICIENT = "BACKTEST_EVIDENCE_INSUFFICIENT"
    BACKTEST_NO_SKILL = "BACKTEST_NO_SKILL"
    ARRIVALS_UNAVAILABLE = "ARRIVALS_UNAVAILABLE"


class Confidence(StrEnum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"


_CONF_ORDER = (Confidence.LOW, Confidence.MEDIUM, Confidence.HIGH)


@dataclass(frozen=True, slots=True)
class EvaluationThresholds:
    """Fixed before evaluation; recorded verbatim in every report. Never tuned on outcomes."""

    version: str
    production_high_ratio: Decimal  # production / prior median >= this -> "high" anomaly
    strong_signal_ratio: Decimal  # >= this -> strong (pre-cap HIGH) signal
    price_low_ratio: Decimal  # window price / prior median <= this -> below baseline
    min_price_days: int  # priced days needed in one post-harvest window
    post_harvest_days: int  # window = harvest window + this many days after its end
    min_backtest_cases: int  # evaluated cases below this are a SMALL_SAMPLE
    calibration_bands: tuple[Decimal, ...]  # production-ratio band edges, ascending

    def __post_init__(self) -> None:
        if not (_ZERO < self.price_low_ratio < 1 < self.production_high_ratio):
            raise ValueError("need 0 < price_low_ratio < 1 < production_high_ratio")
        if self.strong_signal_ratio < self.production_high_ratio:
            raise ValueError("strong_signal_ratio must be >= production_high_ratio")
        if self.min_price_days < 1 or self.post_harvest_days < 0 or self.min_backtest_cases < 1:
            raise ValueError("day and case minimums must be positive")
        if list(self.calibration_bands) != sorted(set(self.calibration_bands)):
            raise ValueError("calibration bands must be strictly ascending")

    def as_dict(self) -> dict[str, Any]:
        return {
            "version": self.version,
            "production_high_ratio": str(self.production_high_ratio),
            "strong_signal_ratio": str(self.strong_signal_ratio),
            "price_low_ratio": str(self.price_low_ratio),
            "min_price_days": self.min_price_days,
            "post_harvest_days": self.post_harvest_days,
            "min_backtest_cases": self.min_backtest_cases,
            "min_reference_seasons": MIN_REFERENCE_SEASONS,
            "calibration_bands": [str(b) for b in self.calibration_bands],
            "baseline": "median of strictly prior seasons, same region version/crop/season",
            "price_deflation": PRICE_DEFLATION,
            "hit_rate": "TP / (TP + FN)",
            "false_alarm_rate": "FP / (FP + TN)",
            "precision": "TP / (TP + FP)",
            "base_rate": "(TP + FN) / evaluated",
        }


THRESHOLDS = EvaluationThresholds(
    version="F08-EVAL-v1 fixed 2026-12-10 before any outcome was computed",
    production_high_ratio=Decimal("1.15"),
    strong_signal_ratio=Decimal("1.30"),
    price_low_ratio=Decimal("0.90"),
    min_price_days=15,
    post_harvest_days=30,
    min_backtest_cases=30,
    calibration_bands=(Decimal("1.00"), Decimal("1.15"), Decimal("1.30")),
)


# ---- inputs --------------------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class ProductionRecord:
    """One statistics cell already resolved to a region version (caller: resolve_region)."""

    region_id: str
    crop_label: str
    season: SeasonKind
    crop_year: str  # YYYY-YY
    production: Decimal | None  # None = not reported (never zero)
    unit: str

    def __post_init__(self) -> None:
        if "@" not in self.region_id:
            raise ValueError("region_id must be a district version '<id>@<era>'")
        if crop_year_window(self.crop_year) is None:
            raise ValueError(f"bad crop year {self.crop_year!r}")
        if self.production is not None and self.production < _ZERO:
            raise ValueError("production must not be negative")


@dataclass(frozen=True, slots=True)
class UnresolvedRow:
    """A statistics row that did not resolve to one region version; counted, never merged."""

    district_label: str
    crop_label: str
    crop_year: str
    reason: Reason


@dataclass(frozen=True, slots=True)
class PriceObservation:
    """One reported modal price (INR/kg) whose market resolved to `region_id` on `day`."""

    region_id: str
    crop_id: str
    market_id: str
    day: date
    modal_inr_per_kg: Decimal

    def __post_init__(self) -> None:
        if self.modal_inr_per_kg <= _ZERO:
            raise ValueError("a non-positive modal price is not a price")


# ---- baselines -----------------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class Anomaly:
    ratio: Decimal | None  # target / prior median; None when unsupported
    target: Decimal | None
    baseline: Decimal | None
    prior_seasons: tuple[str, ...]
    reasons: tuple[Reason, ...]


def _start_year(crop_year: str) -> int:
    window = crop_year_window(crop_year)
    if window is None:
        raise ValueError(f"bad crop year {crop_year!r}")
    return window[0].year


def _crop_year(start: int) -> str:
    return f"{start}-{(start + 1) % 100:02d}"


def production_anomaly(series: Mapping[str, Decimal | None], target_year: str) -> Anomaly:
    """Target production vs the median of strictly earlier reported seasons (same region/crop)."""
    start = _start_year(target_year)
    prior = sorted(
        (y for y, v in series.items() if v is not None and _start_year(y) < start),
        key=_start_year,
    )
    target = series.get(target_year)
    reasons: list[Reason] = []
    if target is None:
        reasons.append(Reason.TARGET_PRODUCTION_MISSING)
    if len(prior) < MIN_REFERENCE_SEASONS:
        reasons.append(Reason.MISSING_SEASONS)
    baseline = median([v for y in prior if (v := series[y]) is not None]) if prior else None
    if baseline is not None and baseline <= _ZERO:
        reasons.append(Reason.PRODUCTION_BASELINE_NOT_POSITIVE)
    if reasons or target is None or baseline is None:
        return Anomaly(None, target, baseline, tuple(prior), tuple(reasons))
    return Anomaly(target / baseline, target, baseline, tuple(prior), ())


def price_window(window: SeasonWindow, crop_year: str, post_harvest_days: int) -> tuple[date, date]:
    """Harvest window of a crop year (start anchored inside Jul..Jun) plus the post-harvest tail."""
    start = _start_year(crop_year)
    anchor = start if window.start.month >= 7 else start + 1
    begin, end = window.resolve_for_start_year(anchor)
    return begin, end + timedelta(days=post_harvest_days)


def _window_price(
    daily: Mapping[date, Decimal], span: tuple[date, date], min_days: int
) -> tuple[Decimal | None, int]:
    values = [p for d, p in daily.items() if span[0] <= d <= span[1]]
    return (median(values) if len(values) >= min_days else None), len(values)


def daily_prices(observations: Iterable[PriceObservation]) -> dict[date, Decimal]:
    """Median modal price per day across reporting markets/varieties. Absent days stay absent."""
    by_day: dict[date, list[Decimal]] = defaultdict(list)
    for obs in observations:
        by_day[obs.day].append(obs.modal_inr_per_kg)
    return {d: median(v) for d, v in sorted(by_day.items())}


def price_anomaly(
    daily: Mapping[date, Decimal],
    window: SeasonWindow,
    target_year: str,
    thresholds: EvaluationThresholds = THRESHOLDS,
) -> tuple[Anomaly, int]:
    """Post-harvest window price vs the same window in strictly prior crop years.

    Returns the anomaly and the number of priced days in the target window.
    """
    start = _start_year(target_year)
    target_span = price_window(window, target_year, thresholds.post_harvest_days)
    target, days = _window_price(daily, target_span, thresholds.min_price_days)
    reasons: list[Reason] = []
    if days == 0:
        reasons.append(Reason.NO_PRICE_DAYS)
    elif target is None:
        reasons.append(Reason.PRICE_DAYS_BELOW_MIN)
    first = min(daily).year - 1 if daily else start
    prior: list[tuple[str, Decimal]] = []
    for y in range(first, start):
        year = _crop_year(y)
        span = price_window(window, year, thresholds.post_harvest_days)
        # A prior window must close before the target window opens (no overlap, no lookahead).
        if span[1] >= target_span[0]:
            continue
        value, _ = _window_price(daily, span, thresholds.min_price_days)
        if value is not None:
            prior.append((year, value))
    if len(prior) < MIN_REFERENCE_SEASONS:
        reasons.append(Reason.PRICE_BASELINE_BELOW_MIN_SEASONS)
    baseline = median([v for _, v in prior]) if prior else None
    years = tuple(y for y, _ in prior)
    if reasons or target is None or baseline is None:
        return Anomaly(None, target, baseline, years, tuple(reasons)), days
    return Anomaly(target / baseline, target, baseline, years, ()), days


def unit_block_reason(crop_label: str, production_unit: str) -> str | None:
    """Crops whose statistics basis cannot be compared with mandi commodities (never mapped)."""
    if reason := basis_review_reason(crop_label):
        return reason
    if production_unit.strip().lower() not in ("tonnes", "tonne"):
        return f"production in {production_unit.strip() or 'unknown unit'}"
    return None


# ---- backtest ------------------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class BacktestCase:
    region_id: str
    crop_label: str
    crop_id: str | None
    season: SeasonKind
    crop_year: str
    production: Anomaly | None
    price: Anomaly | None
    price_days: int
    reasons: tuple[Reason, ...]  # empty only for evaluated cases (ARRIVALS_UNAVAILABLE aside)

    @property
    def evaluated(self) -> bool:
        return (
            self.production is not None
            and self.production.ratio is not None
            and self.price is not None
            and self.price.ratio is not None
        )

    def as_dict(self) -> dict[str, Any]:
        def anomaly(a: Anomaly | None) -> dict[str, Any] | None:
            if a is None:
                return None
            return {
                "ratio": None if a.ratio is None else str(a.ratio.quantize(_RATE)),
                "target": None if a.target is None else str(a.target),
                "baseline": None if a.baseline is None else str(a.baseline),
                "prior_seasons": list(a.prior_seasons),
                "reasons": [str(r) for r in a.reasons],
            }

        return {
            "region_id": self.region_id, "crop_label": self.crop_label, "crop_id": self.crop_id,
            "season": str(self.season), "crop_year": self.crop_year,
            "evaluated": self.evaluated, "production": anomaly(self.production),
            "price": anomaly(self.price), "price_days": self.price_days,
            "reasons": [str(r) for r in self.reasons],
        }  # fmt: skip


def _rate(num: int, den: int) -> str | None:
    return None if den == 0 else str((Decimal(num) / Decimal(den)).quantize(_RATE, ROUND_HALF_EVEN))


@dataclass(frozen=True, slots=True)
class BacktestCounts:
    tp: int = 0  # high production, then price below baseline
    fp: int = 0  # high production, price not below baseline
    fn: int = 0  # not high, price below baseline
    tn: int = 0

    @property
    def evaluated(self) -> int:
        return self.tp + self.fp + self.fn + self.tn

    def as_dict(self, thresholds: EvaluationThresholds = THRESHOLDS) -> dict[str, Any]:
        return {
            "tp": self.tp, "fp": self.fp, "fn": self.fn, "tn": self.tn,
            "evaluated": self.evaluated,
            "hit_rate": _rate(self.tp, self.tp + self.fn),
            "false_alarm_rate": _rate(self.fp, self.fp + self.tn),
            "precision": _rate(self.tp, self.tp + self.fp),
            "base_rate": _rate(self.tp + self.fn, self.evaluated),
            "small_sample": self.evaluated < thresholds.min_backtest_cases,
        }  # fmt: skip


@dataclass(frozen=True, slots=True)
class BacktestReport:
    thresholds: EvaluationThresholds
    cases: tuple[BacktestCase, ...]
    unresolved: tuple[UnresolvedRow, ...]
    counts: BacktestCounts
    by_crop_season: dict[str, BacktestCounts] = field(default_factory=dict)

    def calibration(self) -> list[dict[str, Any]]:
        """Observed below-baseline price frequency per fixed production-ratio band."""
        edges = self.thresholds.calibration_bands
        bands: list[tuple[Decimal | None, Decimal | None]] = [
            (None, edges[0]),
            *pairwise(edges),
            (edges[-1], None),
        ]
        out = []
        for low, high in bands:
            hits = n = 0
            for c in self.cases:
                if not c.evaluated or c.production is None or c.price is None:
                    continue
                pr, px = c.production.ratio, c.price.ratio
                assert pr is not None and px is not None
                if (low is None or pr >= low) and (high is None or pr < high):
                    n += 1
                    hits += px <= self.thresholds.price_low_ratio
            out.append({
                "production_ratio_from": None if low is None else str(low),
                "production_ratio_below": None if high is None else str(high),
                "cases": n, "price_below_baseline": hits,
                "observed_rate": _rate(hits, n),
                "small_sample": n < self.thresholds.min_backtest_cases,
            })  # fmt: skip
        return out

    def as_dict(self) -> dict[str, Any]:
        attempted = len(self.cases)
        reason_counts: dict[str, int] = defaultdict(int)
        primary: dict[str, int] = defaultdict(int)
        for c in self.cases:
            blocking = [r for r in c.reasons if r is not Reason.ARRIVALS_UNAVAILABLE]
            for r in blocking:
                reason_counts[str(r)] += 1
            if blocking and not c.evaluated:
                primary[str(blocking[0])] += 1
        unresolved: dict[str, int] = defaultdict(int)
        for u in self.unresolved:
            unresolved[str(u.reason)] += 1
        evaluated = self.counts.evaluated
        return {
            "thresholds": self.thresholds.as_dict(),
            "timing": "ASSOCIATION_ONLY: official production figures for a season are published "
            "after its harvest, so this backtest shows whether high production and low prices "
            "went together, not that the figure was known when the prices were set",
            "arrivals": "UNAVAILABLE: price source has no arrival quantities; "
            "every result carries ARRIVALS_UNAVAILABLE and confidence is capped at LOW",
            "coverage": {
                "attempted_cells": attempted,
                "evaluated_cells": evaluated,
                "coverage": _rate(evaluated, attempted),
                "abstained_by_primary_reason": dict(sorted(primary.items())),
                "reason_occurrences": dict(sorted(reason_counts.items())),
                "unresolved_production_rows": dict(sorted(unresolved.items())),
            },
            "overall": self.counts.as_dict(self.thresholds),
            "by_crop_season": {
                k: v.as_dict(self.thresholds) for k, v in sorted(self.by_crop_season.items())
            },
            "calibration_by_production_ratio_band": self.calibration(),
            "calibration_by_confidence_bucket": {
                "note": "all results are capped at LOW (ARRIVALS_UNAVAILABLE); confidence "
                "buckets collapse into one, so they carry no calibration information",
                "LOW": self.counts.as_dict(self.thresholds),
            },
            "cases": [c.as_dict() for c in self.cases],
        }


def run_backtest(
    production: Sequence[ProductionRecord],
    prices: Sequence[PriceObservation],
    *,
    crop_map: Mapping[str, str],
    harvest_windows: Mapping[tuple[str, SeasonKind], SeasonWindow],
    unresolved: Sequence[UnresolvedRow] = (),
    thresholds: EvaluationThresholds = THRESHOLDS,
) -> BacktestReport:
    """Every reported (region version, crop, season, crop year) is one attempted held-out case.

    `crop_map` holds reviewed statistics-crop -> crop_id aliases only; `harvest_windows` reviewed
    windows only. The prediction is `production ratio >= production_high_ratio`; the outcome is
    `post-harvest price ratio <= price_low_ratio`. Both baselines use strictly prior seasons.
    """
    series: dict[tuple[str, str, SeasonKind], dict[str, Decimal | None]] = defaultdict(dict)
    conflicts: set[tuple[str, str, SeasonKind, str]] = set()
    units: dict[tuple[str, str, SeasonKind], set[str]] = defaultdict(set)
    for rec in production:
        key = (rec.region_id, rec.crop_label, rec.season)
        units[key].add(rec.unit)
        cell = series[key]
        if rec.crop_year in cell and cell[rec.crop_year] != rec.production:
            conflicts.add((*key, rec.crop_year))
        cell[rec.crop_year] = rec.production
    for region, crop, season, year in conflicts:
        series[(region, crop, season)][year] = None  # conflicting value is unknown, not zero
    mixed = granularity_conflicts(
        (r.region_id, r.crop_label, r.crop_year, r.season) for r in production
    )
    obs_by: dict[tuple[str, str], list[PriceObservation]] = defaultdict(list)
    regions_with_markets: set[str] = set()
    for obs in prices:
        obs_by[(obs.region_id, obs.crop_id)].append(obs)
        regions_with_markets.add(obs.region_id)
    daily_cache: dict[tuple[str, str], dict[date, Decimal]] = {}

    cases: list[BacktestCase] = []
    totals = {"tp": 0, "fp": 0, "fn": 0, "tn": 0}
    groups: dict[str, dict[str, int]] = defaultdict(lambda: {"tp": 0, "fp": 0, "fn": 0, "tn": 0})
    for key in sorted(series):
        region, crop_label, season = key
        cell = series[key]
        unit_reason = next(
            (r for u in sorted(units[key]) if (r := unit_block_reason(crop_label, u))), None
        )
        crop_id = crop_map.get(crop_label)
        for year in sorted(cell, key=_start_year):
            reasons: list[Reason] = []
            if unit_reason is not None:
                reasons.append(Reason.UNIT_BLOCKED_CROP)
            if crop_id is None:
                reasons.append(Reason.CROP_NOT_MAPPED)
            if (region, crop_label, year) in mixed:
                reasons.append(Reason.GRANULARITY_CONFLICT)
            if (*key, year) in conflicts:
                reasons.append(Reason.PRODUCTION_CONFLICT)
            prod = production_anomaly(cell, year)
            reasons.extend(prod.reasons)
            window = harvest_windows.get((crop_id, season)) if crop_id else None
            price: Anomaly | None = None
            days = 0
            if crop_id is not None and window is None:
                reasons.append(Reason.HARVEST_WINDOW_MISSING)
            if region not in regions_with_markets:
                reasons.append(Reason.NO_MAPPED_MARKET)
            elif crop_id is not None and window is not None:
                pkey = (region, crop_id)
                if pkey not in daily_cache:
                    daily_cache[pkey] = daily_prices(obs_by.get(pkey, ()))
                price, days = price_anomaly(daily_cache[pkey], window, year, thresholds)
                reasons.extend(price.reasons)
            reasons.append(Reason.ARRIVALS_UNAVAILABLE)
            blocked = any(r is not Reason.ARRIVALS_UNAVAILABLE for r in reasons)
            case = BacktestCase(
                region, crop_label, crop_id, season, year,
                prod, price, days, tuple(dict.fromkeys(reasons)),
            )  # fmt: skip
            cases.append(case)
            if blocked or not case.evaluated or prod.ratio is None or price is None:
                continue
            assert price.ratio is not None
            alarm = prod.ratio >= thresholds.production_high_ratio
            fell = price.ratio <= thresholds.price_low_ratio
            cell_key = {(True, True): "tp", (True, False): "fp",
                        (False, True): "fn", (False, False): "tn"}[(alarm, fell)]  # fmt: skip
            totals[cell_key] += 1
            groups[f"{crop_id}|{season}"][cell_key] += 1
    return BacktestReport(
        thresholds=thresholds,
        cases=tuple(cases),
        unresolved=tuple(unresolved),
        counts=BacktestCounts(**totals),
        by_crop_season={k: BacktestCounts(**v) for k, v in groups.items()},
    )


# ---- live assessment -----------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class OversupplyAssessment:
    result: OversupplyResult
    confidence: Confidence | None  # None when abstaining
    uncapped_confidence: Confidence | None
    production_ratio: Decimal | None
    reasons: tuple[Reason, ...]  # always includes ARRIVALS_UNAVAILABLE when arrivals are absent


def assess(
    production: Anomaly,
    price_baseline_seasons: int,
    track_record: BacktestCounts | None,
    *,
    arrivals_available: bool = False,
    extra_reasons: Sequence[Reason] = (),
    thresholds: EvaluationThresholds = THRESHOLDS,
) -> OversupplyAssessment:
    """Classify a season's production anomaly; production alone never suffices.

    ELEVATED / NOT_ELEVATED need (a) a supported production anomaly, (b) a post-harvest price
    baseline of >= MIN_REFERENCE_SEASONS seasons for the same region version and crop, and (c) a
    backtest track record for this crop/season with >= min_backtest_cases evaluated cases whose
    alarm precision beats the base rate of price falls. Without arrivals confidence is LOW.
    """
    reasons: list[Reason] = [*extra_reasons, *production.reasons]
    if price_baseline_seasons < MIN_REFERENCE_SEASONS:
        reasons.append(Reason.PRICE_BASELINE_BELOW_MIN_SEASONS)
    if track_record is None or track_record.evaluated < thresholds.min_backtest_cases:
        reasons.append(Reason.BACKTEST_EVIDENCE_INSUFFICIENT)
    else:
        alarms = track_record.tp + track_record.fp
        falls = track_record.tp + track_record.fn
        # precision > base rate  <=>  tp * evaluated > falls * alarms (exact integer test)
        if alarms == 0 or track_record.tp * track_record.evaluated <= falls * alarms:
            reasons.append(Reason.BACKTEST_NO_SKILL)
    if not arrivals_available:
        reasons.append(Reason.ARRIVALS_UNAVAILABLE)
    ordered = tuple(dict.fromkeys(reasons))
    blocking = [r for r in ordered if r is not Reason.ARRIVALS_UNAVAILABLE]
    ratio = production.ratio
    if blocking or ratio is None:
        return OversupplyAssessment(
            OversupplyResult.INSUFFICIENT_EVIDENCE, None, None, ratio, ordered
        )
    elevated = ratio >= thresholds.production_high_ratio
    strong = (
        ratio >= thresholds.strong_signal_ratio
        if elevated
        else ratio <= 2 - thresholds.strong_signal_ratio
    )
    uncapped = Confidence.HIGH if strong else Confidence.MEDIUM
    capped = (
        uncapped if arrivals_available else min(uncapped, Confidence.LOW, key=_CONF_ORDER.index)
    )
    result = (
        OversupplyResult.OVERSUPPLY_RISK_ELEVATED if elevated else OversupplyResult.NOT_ELEVATED
    )
    return OversupplyAssessment(result, capped, uncapped, ratio, ordered)
