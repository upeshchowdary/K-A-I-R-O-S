"""Regional crop area, production, and yield statistics (DES/OGD AP districts & FAOSTAT).

Every record distinguishes historical district aggregates from plot/farm measurements, tracks
canonical units (`ha`, `tonnes`, `t/ha`), preserves NOT_REPORTED for missing numbers (never 0),
and validates provenance + non-negativity.
"""

from collections.abc import Mapping
from datetime import UTC, datetime
from decimal import Decimal
from typing import Literal

from farmmargin.core.numeric import exact_decimal
from farmmargin.domain.sources.batch import CanonicalRecord, Normalizer, RowError

COLUMNS = (
    "state_name",
    "district_name",
    "crop_year",
    "season",
    "crop",
    "area_ha",
    "production_tonnes",
)

ProductClass = Literal["OFFICIAL_STATISTICS", "INTERNATIONAL_BULK"]


class CropStatsNormalizer:
    """Normalize reviewed regional crop statistics rows."""

    def __init__(self, product_class: ProductClass = "OFFICIAL_STATISTICS") -> None:
        self._product_class = product_class

    def bind(self, state_scope: str) -> Normalizer:
        def normalize(cells: Mapping[str, str | None], row_number: int) -> CanonicalRecord:
            state = (cells.get("state_name") or "").strip()
            district = (cells.get("district_name") or "").strip()
            crop_year_raw = (cells.get("crop_year") or "").strip()
            season = (cells.get("season") or "").strip()
            crop = (cells.get("crop") or "").strip()
            if not state or not district or not crop_year_raw or not season or not crop:
                raise RowError("INVALID_VALUE", "Crop stats key column empty")
            if state_scope and state.casefold() != state_scope.casefold():
                raise RowError("OUT_OF_PARTITION", f"Unexpected state {state!r}")

            year_start = int(crop_year_raw[:4])
            if year_start < 1950 or year_start > 2100:
                raise RowError("INVALID_VALUE", f"Implausible crop_year {crop_year_raw!r}")

            missing: dict[str, str] = {}
            area_val: Decimal | None = None
            prod_val: Decimal | None = None
            area_raw = cells.get("area_ha")
            prod_raw = cells.get("production_tonnes")

            if area_raw is None or area_raw.strip().upper() in ("", "NA", "-"):
                missing["area_ha"] = "NOT_REPORTED"
            else:
                area_val = exact_decimal(area_raw)
                if area_val < 0:
                    raise RowError("INVALID_VALUE", "Negative cropped area")

            if prod_raw is None or prod_raw.strip().upper() in ("", "NA", "-"):
                missing["production_tonnes"] = "NOT_REPORTED"
            else:
                prod_val = exact_decimal(prod_raw)
                if prod_val < 0:
                    raise RowError("INVALID_VALUE", "Negative production")

            yield_str: str | None = None
            if area_val is not None and prod_val is not None and area_val > 0:
                yield_str = format((prod_val / area_val).quantize(Decimal("0.0001")), "f")
            else:
                missing["yield_t_ha"] = "NOT_REPORTED"

            values: dict[str, str | None] = {
                "area_ha": format(area_val, "f") if area_val is not None else None,
                "crop": crop,
                "crop_year": crop_year_raw,
                "district_name": district,
                "product_class": self._product_class,
                "production_tonnes": format(prod_val, "f") if prod_val is not None else None,
                "season": season,
                "spatial_support": "DISTRICT",
                "state_name": state,
                "unit_area": "ha",
                "unit_production": "tonnes",
                "unit_yield": "t/ha",
                "yield_t_ha": yield_str,
            }
            return CanonicalRecord.model_validate(
                dict(
                    natural_key=(state, district, crop_year_raw, season, crop),
                    values=tuple(sorted(values.items())),
                    missing=tuple(sorted(missing.items())),
                    effective_at=datetime(year_start, 6, 1, tzinfo=UTC),
                )
            )

        return normalize
