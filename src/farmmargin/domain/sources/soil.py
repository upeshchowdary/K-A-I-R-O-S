"""Modelled soil property priors (SoilGrids 2.0; feasibility Phase A, CD-P03-03).

Every value is MODELLED: a 250 m digital-soil-map prediction with its 5-95% quantile interval,
never a laboratory or field measurement. A record keeps:
- the property and its exact depth interval;
- the quantiles, mean and median in the provider's target units (mapped integers divided by the
  reviewed `d_factor`, exactly);
- the provider's raw uncertainty index, stored as given and not interpreted;
- the spatial support and product version.
A null stays missing, never zero. Lab results (Soil Health Card uploads) are a different evidence
class and are never merged with these.
"""

import re
from collections.abc import Iterable, Mapping
from decimal import Decimal
from typing import Annotated

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant
from farmmargin.core.numeric import StrictModel, exact_decimal
from farmmargin.domain.sources.batch import CanonicalRecord, Normalizer, RowError

_POINT = r"(-?\d{1,2}\.\d{3})_(-?\d{1,3}\.\d{3})"


class SoilPoint(StrictModel):
    """A point with exactly three decimals (about 110 m), finer than the 250 m product cells."""

    lat: Decimal = Field(ge=-90, le=90)
    lon: Decimal = Field(ge=-180, le=180)

    @model_validator(mode="after")
    def three_decimals(self) -> "SoilPoint":
        if any(v.as_tuple().exponent != -3 for v in (self.lat, self.lon)):
            raise ValueError("Soil point coordinates use exactly three decimals")
        return self

    @property
    def point_id(self) -> str:
        return f"{self.lat}_{self.lon}"

    @classmethod
    def parse(cls, text: str) -> "SoilPoint":
        match = re.fullmatch(_POINT, text)
        if match is None:
            raise ValueError("Soil point IDs look like 16.310_80.440")
        return cls(lat=Decimal(match[1]), lon=Decimal(match[2]))


STATISTICS = ("Q0.05", "Q0.5", "Q0.95", "mean", "uncertainty")
COLUMNS = ("property", "depth_top_cm", "depth_bottom_cm", "q05", "q50", "q95", "mean",
           "uncertainty", "mapped_units", "d_factor", "target_units", "latitude", "longitude")  # fmt: skip


class SoilProperty(StrictModel):
    """Reviewed meaning of one SoilGrids property (units and conversion as the API declares)."""

    name: Annotated[str, Field(pattern=r"^[a-z0-9]{2,12}$")]  # e.g. clay, soc, phh2o
    variable_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{1,63}$")]
    mapped_units: NonEmpty  # e.g. "g/kg" as the API labels the integers
    d_factor: int = Field(gt=0)
    target_units: NonEmpty  # e.g. "%"


class SoilProduct(StrictModel):
    product: NonEmpty  # "SoilGrids 2.0"
    spatial_support: NonEmpty  # "250m"
    reference_date: UTCInstant  # documented in the config with its evidence


class SoilNormalizer:
    def __init__(self, properties: Iterable[SoilProperty], product: SoilProduct) -> None:
        self.properties = {p.name: p for p in properties}
        if not self.properties:
            raise ValueError("At least one reviewed property is needed")
        self.product = product

    def bind(self, point: SoilPoint, depths: Iterable[tuple[int, int]]) -> Normalizer:
        allowed = set(depths)

        def normalize(cells: Mapping[str, str | None], row_number: int) -> CanonicalRecord:
            return self._row(cells, point, allowed)

        return normalize

    def _row(
        self, cells: Mapping[str, str | None], point: SoilPoint, depths: set[tuple[int, int]]
    ) -> CanonicalRecord:
        prop = self.properties.get(cells.get("property") or "")
        if prop is None:
            raise RowError("UNMAPPED_ALIAS", "property has no reviewed meaning")
        if (cells.get("mapped_units"), cells.get("target_units"), cells.get("d_factor")) != (
            prop.mapped_units, prop.target_units, str(prop.d_factor),
        ):  # fmt: skip
            raise RowError("INVALID_VALUE", "units or conversion differ from the reviewed ones")
        top, bottom = int(cells.get("depth_top_cm") or -1), int(cells.get("depth_bottom_cm") or -1)
        located = (
            exact_decimal(cells.get("latitude") or ""),
            exact_decimal(cells.get("longitude") or ""),
        )
        if (top, bottom) not in depths or located != (point.lat, point.lon):
            raise RowError("OUT_OF_PARTITION", "row is for another depth or point")
        factor = Decimal(prop.d_factor)
        values: dict[str, str | None] = {
            "depth_top_cm": str(top), "depth_bottom_cm": str(bottom),
            "evidence_class": "MODELLED", "point_id": point.point_id,
            "product": self.product.product, "spatial_support": self.product.spatial_support,
            "unit": prop.target_units, "variable_id": prop.variable_id,
        }  # fmt: skip
        missing: dict[str, str] = {}
        for column in ("q05", "q50", "q95", "mean"):
            text = cells.get(column)
            if text is None:
                values[column] = None
                missing[column] = "NOT_REPORTED"  # no prediction here: missing, never zero
            else:
                values[column] = format(exact_decimal(text) / factor, "f")
        raw = cells.get("uncertainty")
        values["uncertainty_index_raw"] = raw  # provider's index, stored as given
        if raw is None:
            missing["uncertainty_index_raw"] = "NOT_REPORTED"
        q05, q50, q95 = (values[c] for c in ("q05", "q50", "q95"))
        if None not in (q05, q50, q95) and not Decimal(q05 or 0) <= Decimal(q50 or 0) <= Decimal(
            q95 or 0
        ):
            raise RowError("INVALID_VALUE", "quantiles are not ordered")
        return CanonicalRecord.model_validate(dict(
            natural_key=(point.point_id, prop.variable_id, f"{top}-{bottom}cm"),
            values=tuple(sorted(values.items())), missing=tuple(sorted(missing.items())),
            effective_at=self.product.reference_date,
        ))  # fmt: skip


def interval(values: Mapping[str, str | None]) -> tuple[Decimal, Decimal] | None:
    """The 5-95% prediction interval, or None when either bound is missing."""
    low, high = values.get("q05"), values.get("q95")
    return None if low is None or high is None else (Decimal(low), Decimal(high))
