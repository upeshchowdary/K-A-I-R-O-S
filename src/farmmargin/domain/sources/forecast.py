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
_KELVIN_OFFSET = Decimal("273.15")


class ForecastField(StrictModel):
    """Reviewed meaning of one model field, as the decoded GRIB2 message identifies it."""

    short_name: NonEmpty  # ecCodes shortName, e.g. "tp", "tmax"
    level: NonEmpty  # ecCodes typeOfLevel, e.g. "surface", "heightAboveGround"
    step_type: Literal["accum", "max", "min", "instant"]
    source_unit: Literal["kg m**-2", "K"]
    variable_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{1,63}$")]
    unit: Literal["mm", "degC"]

    @model_validator(mode="after")
    def consistent(self) -> "ForecastField":
        if (self.source_unit, self.unit) not in (("kg m**-2", "mm"), ("K", "degC")):
            raise ValueError("Only kg m**-2 -> mm and K -> degC conversions are reviewed")
        if (self.step_type == "accum") != (self.unit == "mm"):
            raise ValueError("Only accumulated fields are water depths")
        return self

    def convert(self, value: Decimal) -> Decimal:
        # 1 kg of liquid water per m2 is a 1 mm layer (density 1000 kg/m3, by definition here).
        return value - _KELVIN_OFFSET if self.unit == "degC" else value


class ModelRun(StrictModel):
    model: Literal["GFS"]
    version: NonEmpty  # from the reviewed config, with its evidence
    resolution: NonEmpty  # e.g. "0.25deg"
    init_time: UTCInstant

    @model_validator(mode="after")
    def synoptic_cycle(self) -> "ModelRun":
        t = self.init_time
        if t.minute or t.second or t.microsecond or t.hour % 6:
            raise ValueError("GFS cycles start at 00, 06, 12 or 18 UTC")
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
        if not 0 <= start < end:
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
            if field.unit == "mm" and value < 0:
                raise RowError("INVALID_VALUE", "negative accumulation")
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
