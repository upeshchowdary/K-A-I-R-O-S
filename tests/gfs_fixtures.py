"""Synthetic GRIB2 messages shaped like NOAA GFS subregion files (values are invented, test-only).

Built with ecCodes from its own sample template, on a 5 x 5 grid of 0.25-degree nodes from
16.00N 80.00E to 17.00N 81.00E, scanning south to north as the NOMADS GRIB filter returns.
"""

from collections.abc import Sequence

import eccodes
import numpy as np

GRID = dict(Ni=5, Nj=5, latitudeOfFirstGridPointInDegrees=16.0,
            longitudeOfFirstGridPointInDegrees=80.0, latitudeOfLastGridPointInDegrees=17.0,
            longitudeOfLastGridPointInDegrees=81.0, iDirectionIncrementInDegrees=0.25,
            jDirectionIncrementInDegrees=0.25, jScansPositively=1)  # fmt: skip


def message(
    short: str, start: int, end: int, values: Sequence[float], *, date: int = 20261207,
    time: int = 0, process: int = 96, missing_at: int | None = None,
) -> bytes:  # fmt: skip
    h = eccodes.codes_grib_new_from_samples("regular_ll_sfc_grib2")
    try:
        for key, value in (("centre", "kwbc"), ("generatingProcessIdentifier", process),
                           ("dataDate", date), ("dataTime", time), *GRID.items(),
                           ("productDefinitionTemplateNumber", 8)):  # fmt: skip
            eccodes.codes_set(h, key, value)
        meaning: tuple[tuple[str, int], ...]
        if short == "tp":
            meaning = (("typeOfFirstFixedSurface", 1), ("parameterCategory", 1),
                       ("parameterNumber", 8), ("typeOfStatisticalProcessing", 1))  # fmt: skip
        else:
            meaning = (("typeOfFirstFixedSurface", 103), ("scaledValueOfFirstFixedSurface", 2),
                       ("scaleFactorOfFirstFixedSurface", 0), ("parameterCategory", 0),
                       ("parameterNumber", 4 if short == "tmax" else 5),
                       ("typeOfStatisticalProcessing", 2 if short == "tmax" else 3))  # fmt: skip
        for key, value in (*meaning, ("startStep", start), ("endStep", end),
                           ("decimalScaleFactor", 2)):  # fmt: skip
            eccodes.codes_set(h, key, value)
        data = np.array(values, dtype=float)
        if missing_at is not None:
            eccodes.codes_set(h, "bitmapPresent", 1)
            data[missing_at] = eccodes.codes_get(h, "missingValue")
        eccodes.codes_set_values(h, data)
        return bytes(eccodes.codes_get_message(h))
    finally:
        eccodes.codes_release(h)


def index(lat: float, lon: float) -> int:
    """Position of a node in a message's values (south-to-north rows of 5)."""
    return round((lat - 16.0) / 0.25) * 5 + round((lon - 80.0) / 0.25)
