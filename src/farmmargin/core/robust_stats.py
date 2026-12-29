"""Exact robust statistics shared by F03 price checks, M01 features and M05 review scores.

Pure Decimal arithmetic in `WORK_CONTEXT`; no floats. An empty sample is refused, never zero.
"""

from collections.abc import Sequence
from decimal import ROUND_CEILING, Decimal

from farmmargin.core.numeric import WORK_CONTEXT


def median(values: Sequence[Decimal]) -> Decimal:
    s, n = sorted(values), len(values)
    if n == 0:
        raise ValueError("median of nothing")
    mid = n // 2
    return s[mid] if n % 2 else WORK_CONTEXT.divide(s[mid - 1] + s[mid], Decimal(2))


def median_absolute_deviation(values: Sequence[Decimal], centre: Decimal) -> Decimal:
    """Raw MAD about `centre` (unscaled; multiply by 1.4826 for a normal-consistent sigma)."""
    return median([WORK_CONTEXT.abs(WORK_CONTEXT.subtract(x, centre)) for x in values])


def empirical_quantile(values: Sequence[Decimal], q: Decimal) -> Decimal:
    """Inverted-CDF quantile: the smallest value with at least q of the sample at or below it."""
    if not values:
        raise ValueError("quantile of nothing")
    if not Decimal(0) <= q <= Decimal(1):
        raise ValueError("quantile level must be within [0, 1]")
    s = sorted(values)
    rank = int((q * len(s)).to_integral_value(rounding=ROUND_CEILING))
    return s[max(rank, 1) - 1]
