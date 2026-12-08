"""Weather covariates and KAIROS-derived risk advisories (CD-P03-03, ADR-0006).

Product classes are different facts, and none stands in for another:
- historical covariates (reanalysis, satellite estimates, station observations) describe a
  past valid day at a grid cell or station;
- gridded forecasts carry an issue time and a valid window;
- KAIROS-derived risk advisories are analytical alerts built from multi-source weather/disaster
  feeds, and are NEVER official government warnings (IMD is superseded per ADR-0006).

A coarse grid value is a cell covariate, never a field measurement. Daily values keep their
aggregation and time convention: a POWER day is a local-solar-time (LST) day, offset from UTC by
longitude/15 hours, so it is not an IST day. Rainfall totals are summed only over complete
ranges. A missing day makes the total unknown, never a smaller number.
"""

import re
from collections.abc import Iterable, Mapping
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import StrictModel, exact_decimal
from farmmargin.domain.sources.batch import CanonicalRecord, Normalizer, RowError

HistoricalClass = Literal["STATION_OBSERVED", "REANALYSIS", "SATELLITE_ESTIMATE"]
Aggregation = Literal["DAILY_TOTAL", "DAILY_MAX", "DAILY_MIN", "DAILY_MEAN"]
CanonicalUnit = Literal["mm/day", "degC", "percent", "m/s", "MJ/m2/day", "kPa", "m3/m3"]
VariableId = Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{1,63}$")]
_CELL = re.compile(r"(-?\d{1,2}\.\d{2})_(-?\d{1,3}\.\d{2})")
_ABSOLUTE_ZERO_C = Decimal("-273.15")


class WeatherVariable(StrictModel):
    """Reviewed meaning of one provider parameter."""

    source_name: NonEmpty  # e.g. PRECTOTCORR
    source_unit: NonEmpty  # exactly as the provider labels it, e.g. "C"
    variable_id: VariableId
    unit: CanonicalUnit
    aggregation: Aggregation

    @model_validator(mode="after")
    def totals_are_rates(self) -> "WeatherVariable":
        if (self.aggregation == "DAILY_TOTAL") != (self.unit in ("mm/day", "MJ/m2/day")):
            raise ValueError("Daily totals need a per-day unit, and only totals use one")
        return self


class GridPoint(StrictModel):
    """A point with exactly two decimals (≈1 km). The ID is the partition suffix."""

    lat: Decimal = Field(ge=-90, le=90)
    lon: Decimal = Field(ge=-180, le=180)

    @model_validator(mode="after")
    def two_decimals(self) -> "GridPoint":
        if any(v.as_tuple().exponent != -2 for v in (self.lat, self.lon)):
            raise ValueError("Grid point coordinates use exactly two decimals")
        return self

    @property
    def point_id(self) -> str:
        return f"{self.lat}_{self.lon}"

    @classmethod
    def parse(cls, text: str) -> "GridPoint":
        match = _CELL.fullmatch(text)
        if match is None:
            raise ValueError("Grid point IDs look like 16.31_80.44")
        return cls(lat=Decimal(match[1]), lon=Decimal(match[2]))


def lst_day_start_utc(day: date, lon: Decimal) -> datetime:
    """Start of a local-solar-time day in UTC: LST = UTC + lon * 4 minutes (exact)."""
    offset = timedelta(microseconds=int(lon * 240 * 1_000_000))
    return datetime.combine(day, time(), UTC) - offset


def _plain(value: Decimal) -> str:
    value = value.normalize()
    return "0" if value == 0 else format(value, "f")


class PointDailyNormalizer:
    """Rows `valid_date, parameter, value, unit, latitude, longitude` for one point and month."""

    def __init__(
        self, variables: Iterable[WeatherVariable], product_class: HistoricalClass
    ) -> None:
        self.variables = {v.source_name: v for v in variables}
        if not self.variables:
            raise ValueError("At least one reviewed variable is needed")
        self.product_class = product_class

    def bind(self, year: int, month: int, point: GridPoint) -> Normalizer:
        def normalize(cells: Mapping[str, str | None], row_number: int) -> CanonicalRecord:
            return self._row(cells, year, month, point)

        return normalize

    def _row(
        self, cells: Mapping[str, str | None], year: int, month: int, point: GridPoint
    ) -> CanonicalRecord:
        variable = self.variables.get(cells.get("parameter") or "")
        if variable is None:
            raise RowError("UNMAPPED_ALIAS", "parameter has no reviewed meaning")
        if cells.get("unit") != variable.source_unit:
            raise RowError("INVALID_VALUE", "unit differs from the reviewed source unit")
        day = date.fromisoformat(cells.get("valid_date") or "")
        located = (exact_decimal(cells.get("latitude") or ""),
                   exact_decimal(cells.get("longitude") or ""))  # fmt: skip
        if (day.year, day.month) != (year, month) or located != (point.lat, point.lon):
            raise RowError("OUT_OF_PARTITION", "row is for another month or point")
        text = cells.get("value")
        values: dict[str, str | None] = {
            "aggregation": variable.aggregation, "point_id": point.point_id,
            "product_class": self.product_class, "time_convention": "LST",
            "unit": variable.unit, "valid_date": day.isoformat(),
            "variable_id": variable.variable_id, "value": None,
        }  # fmt: skip
        missing: dict[str, str] = {}
        if text is None:  # the provider's fill value or null: no valid value, never zero
            missing["value"] = "NOT_REPORTED"
        else:
            value = exact_decimal(text)
            if variable.aggregation == "DAILY_TOTAL" and value < 0:
                raise RowError("INVALID_VALUE", "negative daily total")
            if variable.unit == "degC" and value <= _ABSOLUTE_ZERO_C:
                raise RowError("INVALID_VALUE", "temperature below absolute zero")
            if variable.unit == "percent" and not 0 <= value <= 100:
                raise RowError("INVALID_VALUE", "percentage outside 0..100")
            if variable.unit == "m/s" and value < 0:
                raise RowError("INVALID_VALUE", "negative wind speed")
            if variable.unit == "kPa" and value <= 0:
                raise RowError("INVALID_VALUE", "non-positive surface pressure")
            if variable.unit == "m3/m3" and not 0 <= value <= 1:
                raise RowError("INVALID_VALUE", "volumetric soil moisture outside 0..1")
            values["value"] = _plain(value)
        return CanonicalRecord.model_validate(
            dict(
                natural_key=(point.point_id, variable.variable_id, day.isoformat()),
                values=tuple(sorted(values.items())),
                missing=tuple(sorted(missing.items())),
                effective_at=lst_day_start_utc(day, point.lon),
            )
        )


class Accumulation(StrictModel):
    variable_id: VariableId
    start: date
    end: date
    unit: Literal["mm", "MJ/m2"]
    total: Decimal | None  # None when any day is missing: a partial sum is not a total
    days_expected: int = Field(ge=1)
    missing_days: tuple[date, ...]


def accumulate(records: Iterable[CanonicalRecord], start: date, end: date) -> Accumulation:
    """Sum per-day totals over [start, end] for one point and variable (inclusive range)."""
    if end < start:
        raise ValueError("Accumulation range ends before it starts")
    rows = [dict(record.values) for record in records]
    seen = {(v["point_id"], v["variable_id"], v["aggregation"], v["unit"]) for v in rows}
    if len(seen) != 1:
        raise ValueError("Accumulate one point and one variable at a time")
    by_day: dict[date, str | None] = {}
    for v in rows:
        day = date.fromisoformat(v["valid_date"] or "")
        if day in by_day:
            raise ValueError("Duplicate day in accumulation input")
        by_day[day] = v["value"]
    ((_, variable_id, aggregation, unit),) = seen
    if aggregation != "DAILY_TOTAL" or unit not in ("mm/day", "MJ/m2/day"):
        raise ValueError("Only per-day totals can be accumulated")
    days = [start + timedelta(days=i) for i in range((end - start).days + 1)]
    missing = tuple(d for d in days if by_day.get(d) is None)
    total = None if missing else sum((Decimal(by_day[d] or "") for d in days), Decimal(0))
    return Accumulation(
        variable_id=variable_id or "", start=start, end=end,
        unit="mm" if unit == "mm/day" else "MJ/m2", total=total,
        days_expected=len(days), missing_days=missing,
    )  # fmt: skip


AdvisorySeverity = Literal["LOW", "MODERATE", "HIGH", "EXTREME"]


class WeatherRiskAdvisory(StrictModel):
    """KAIROS-derived agricultural weather risk advisory (ADR-0006; never an official warning)."""

    issuer: Literal["KAIROS"] = "KAIROS"
    is_official_government_warning: Literal[False] = False
    district_id: NonEmpty
    hazard: NonEmpty
    severity: AdvisorySeverity
    sources: tuple[NonEmpty, ...] = Field(min_length=1)
    summary: NonEmpty
    issued_at: UTCInstant
    valid_from: UTCInstant
    valid_until: UTCInstant

    @model_validator(mode="after")
    def ordered(self) -> "WeatherRiskAdvisory":
        if not self.valid_from < self.valid_until or self.issued_at > self.valid_until:
            raise ValueError("Advisory window must be ordered and issued before it ends")
        return self

    def status(self, now: datetime) -> Literal["NOT_YET_VALID", "ACTIVE", "EXPIRED"]:
        if now.tzinfo is None:
            raise ValueError("now must be timezone-aware")
        if now >= self.valid_until:
            return "EXPIRED"
        return "ACTIVE" if now >= self.valid_from else "NOT_YET_VALID"
