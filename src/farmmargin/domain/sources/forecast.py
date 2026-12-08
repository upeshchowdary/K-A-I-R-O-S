"""Gridded numerical weather forecasts (CD-P03-03; MASTER_SPEC §5.1 weather tables).

A forecast is a different fact from an observation, a reanalysis or an official warning:
- It is issued by a model run (initialization time, model and version) and is about a valid
  window in the future. Its record's effective time is the initialization time, and it becomes
  usable only when we actually had it (`available_at`, the fetch time), never at init time.
- Each run is a separate forecast. A later run does not revise an earlier one; both are kept for
  backtesting, and decisions use the newest run available at the decision time.
- A forecast window that has ended is EXPIRED for decisions, though it is still kept.
- Accumulations keep their exact window: a GFS precipitation total is either a 6-hour "bucket" or
  a run total from initialization. Windows are UTC. An IST day (18:30Z to 18:30Z) is not made of
  whole 6-hour UTC buckets, so no "IST daily rain" is derived from them.
- Values are grid-node estimates at the model's resolution, never field or station measurements.
"""

from collections.abc import Iterable, Mapping
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import StrictModel, exact_decimal
from farmmargin.domain.sources.batch import CanonicalRecord, Normalizer, RowError
from farmmargin.domain.sources.weather import GridPoint

# NOT_ACCUMULATED: a max/min/instant value; the label is explicit, never a null.
Accumulation = Literal["BUCKET", "RUN_TOTAL", "NOT_ACCUMULATED"]
ModelName = Literal["GFS", "ECMWF_IFS", "ECMWF_AIFS", "OPEN_METEO"]
_KELVIN_OFFSET = Decimal("273.15")
_CONVERSIONS: dict[tuple[str, str], str] = {
    ("kg m**-2", "mm"): "identity",
    ("m", "mm"): "mul1000",
    ("mm", "mm"): "identity",
    ("K", "degC"): "kelvin",
    ("degC", "degC"): "identity",
    ("Pa", "kPa"): "div1000",
    ("kPa", "kPa"): "identity",
    ("W m**-2", "W/m2"): "identity",
    ("J m**-2", "MJ/m2"): "div1e6",
    ("MJ/m2", "MJ/m2"): "identity",
    ("m s**-1", "m/s"): "identity",
    ("m/s", "m/s"): "identity",
    ("km/h", "m/s"): "kmh_to_ms",
    ("%", "percent"): "identity",
    ("Proportion", "m3/m3"): "identity",
    ("m**3 m**-3", "m3/m3"): "identity",
    ("m3/m3", "m3/m3"): "identity",
}


class ForecastField(StrictModel):
    """Reviewed meaning of one model field, as the decoded GRIB2/JSON message identifies it."""

    short_name: NonEmpty  # ecCodes shortName or Open-Meteo param, e.g. "tp", "tmax", "2t"
    level: (
        NonEmpty  # ecCodes typeOfLevel or "surface"/"2m"/"10m", e.g. "surface", "heightAboveGround"
    )
    step_type: Literal["accum", "max", "min", "instant", "avg"]
    source_unit: NonEmpty
    variable_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{1,63}$")]
    unit: Literal["mm", "degC", "kPa", "W/m2", "MJ/m2", "m/s", "percent", "m3/m3"]

    @model_validator(mode="after")
    def consistent(self) -> "ForecastField":
        if (self.source_unit, self.unit) not in _CONVERSIONS:
            raise ValueError(
                f"Unreviewed forecast unit conversion {self.source_unit!r} -> {self.unit!r}"
            )
        if (self.step_type == "accum") != (self.unit in ("mm", "MJ/m2")):
            raise ValueError("Only accumulated fields represent cumulative depths or energy totals")
        return self

    def convert(self, value: Decimal) -> Decimal:
        op = _CONVERSIONS[(self.source_unit, self.unit)]
        if op == "identity":
            return value
        if op == "mul1000":
            return value * Decimal("1000")
        if op == "kelvin":
            return value - _KELVIN_OFFSET
        if op == "div1000":
            return (value / Decimal("1000")).normalize()
        if op == "div1e6":
            return (value / Decimal("1000000")).normalize()
        if op == "kmh_to_ms":
            return (value / Decimal("3.6")).quantize(Decimal("0.01"))
        raise AssertionError("unreachable")


class ModelRun(StrictModel):
    model: ModelName
    version: NonEmpty  # from the reviewed config, with its evidence
    resolution: NonEmpty  # e.g. "0.25deg"
    init_time: UTCInstant

    @model_validator(mode="after")
    def synoptic_cycle(self) -> "ModelRun":
        t = self.init_time
        if self.model in ("GFS", "ECMWF_IFS", "ECMWF_AIFS") and (
            t.minute or t.second or t.microsecond or t.hour % 6
        ):
            raise ValueError(f"{self.model} cycles start at 00, 06, 12 or 18 UTC")
        return self


COLUMNS = ("init_time", "start_step", "end_step", "short_name", "level", "step_type", "value",
           "unit", "resolution", "latitude", "longitude")  # fmt: skip


class ForecastNormalizer:
    """Rows decoded from one run and one lead time; bound to that partition."""

    def __init__(self, fields: Iterable[ForecastField]) -> None:
        self.fields: dict[tuple[str, str, str], ForecastField] = {
            (f.short_name, f.level, f.step_type): f for f in fields
        }
        if not self.fields:
            raise ValueError("At least one reviewed field is needed")

    def bind(self, run: ModelRun, lead_hours: int, points: Iterable[GridPoint]) -> Normalizer:
        allowed = {(p.lat, p.lon) for p in points}

        def normalize(cells: Mapping[str, str | None], row_number: int) -> CanonicalRecord:
            return self._row(cells, run, lead_hours, allowed)

        return normalize

    def _row(
        self, cells: Mapping[str, str | None], run: ModelRun, lead_hours: int,
        allowed: set[tuple[Decimal, Decimal]],
    ) -> CanonicalRecord:  # fmt: skip
        field = self.fields.get((cells.get("short_name") or "", cells.get("level") or "",
                                 cells.get("step_type") or ""))  # fmt: skip
        if field is None:
            raise RowError("UNMAPPED_ALIAS", "field has no reviewed meaning")
        if cells.get("unit") != field.source_unit:
            raise RowError("INVALID_VALUE", "unit differs from the reviewed source unit")
        start, end = int(cells.get("start_step") or -1), int(cells.get("end_step") or -1)
        init = datetime.fromisoformat(cells.get("init_time") or "")
        point = GridPoint(lat=exact_decimal(cells.get("latitude") or ""),
                          lon=exact_decimal(cells.get("longitude") or ""))  # fmt: skip
        if init != run.init_time or end != lead_hours or (point.lat, point.lon) not in allowed:
            raise RowError("OUT_OF_PARTITION", "row is for another run, lead time or point")
        if field.step_type == "instant":
            if start < 0 or start != end:
                raise RowError("INVALID_VALUE", "instantaneous forecast must have start == end")
        elif not 0 <= start < end:
            raise RowError("INVALID_VALUE", "forecast window must be non-empty")
        accumulation: Accumulation = "NOT_ACCUMULATED"
        if field.step_type == "accum":
            accumulation = "RUN_TOTAL" if start == 0 else "BUCKET"
        values: dict[str, str | None] = {
            "accumulation": accumulation, "init_time": init.astimezone(UTC).isoformat(),
            "lead_hours": str(end), "model": run.model, "model_version": run.version,
            "point_id": point.point_id, "product_class": "FORECAST",
            "resolution": run.resolution, "step_type": field.step_type, "unit": field.unit,
            "packing_resolution": cells.get("resolution"),
            "valid_start": (init + timedelta(hours=start)).isoformat(),
            "valid_end": (init + timedelta(hours=end)).isoformat(),
            "variable_id": field.variable_id, "value": None,
        }  # fmt: skip
        missing: dict[str, str] = {}
        text = cells.get("value")
        if text is None:  # bitmap off or missing value: no forecast here, never zero
            missing["value"] = "NOT_REPORTED"
        else:
            value = field.convert(exact_decimal(text))
            if (
                field.unit in ("mm", "W/m2", "MJ/m2", "m/s")
                and value < 0
                and field.short_name not in ("10u", "10v")
            ):
                raise RowError("INVALID_VALUE", "negative nonnegative-bounded physical field")
            if field.unit == "percent" and not 0 <= value <= 100:
                raise RowError("INVALID_VALUE", "percentage outside 0..100")
            if field.unit == "kPa" and value <= 0:
                raise RowError("INVALID_VALUE", "non-positive surface pressure")
            if field.unit == "m3/m3" and not 0 <= value <= 1:
                raise RowError("INVALID_VALUE", "volumetric soil moisture outside 0..1")
            values["value"] = format(value, "f")
        return CanonicalRecord.model_validate(dict(
            natural_key=(point.point_id, field.variable_id, values["valid_start"] or "",
                         values["valid_end"] or "", values["init_time"] or ""),
            values=tuple(sorted(values.items())), missing=tuple(sorted(missing.items())),
            effective_at=init,  # issued at init; usable only from available_at (fetch time)
        ))  # fmt: skip


Status = Literal["ACTIVE", "EXPIRED"]


class ForecastView(StrictModel):
    """One forecast value as a decision at `as_of` may use it."""

    point_id: str
    variable_id: str
    valid_start: datetime
    valid_end: datetime
    init_time: datetime
    available_at: datetime
    value: Decimal | None
    status: Status


def usable_as_of(
    rows: Iterable[tuple[Mapping[str, str | None], datetime]], as_of: datetime
) -> tuple[ForecastView, ...]:
    """Newest run per (point, variable, window) among values we already had at `as_of`.

    `rows` are (record values, available_at). Runs fetched after `as_of` are invisible, so a
    backtest at `as_of` sees exactly what a decision then could have seen.
    """
    if as_of.tzinfo is None:
        raise ValueError("as_of must be timezone-aware")
    best: dict[tuple[str, str, str, str], ForecastView] = {}
    for values, available_at in rows:
        if available_at > as_of or values.get("product_class") != "FORECAST":
            continue
        start = datetime.fromisoformat(values["valid_start"] or "")
        end = datetime.fromisoformat(values["valid_end"] or "")
        view = ForecastView(
            point_id=values["point_id"] or "", variable_id=values["variable_id"] or "",
            valid_start=start, valid_end=end,
            init_time=datetime.fromisoformat(values["init_time"] or ""),
            available_at=available_at,
            value=None if values.get("value") is None else Decimal(values["value"] or ""),
            status="EXPIRED" if end <= as_of else "ACTIVE",
        )  # fmt: skip
        key = (view.point_id, view.variable_id, start.isoformat(), end.isoformat())
        if key not in best or view.init_time > best[key].init_time:
            best[key] = view
    return tuple(best[k] for k in sorted(best))
