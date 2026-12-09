"""Exact risk statistics over integer-paise samples (equal sample weights).

- Quantiles: inverse empirical CDF (Hyndman-Fan type 1), the smallest sample x with F(x) >= p;
  always an actual sample, no interpolation.
- CVaR_alpha(loss): mean of the worst (1 - alpha) probability mass of losses with the boundary
  sample weighted fractionally (Rockafellar-Uryasev / Acerbi-Tasche), so ties and non-integer tail
  sizes are exact. Computed as a rational number, rounded half-up to paise only at the end.
"""

from collections.abc import Sequence
from decimal import ROUND_HALF_UP, Decimal, localcontext
from fractions import Fraction

from farmmargin.core.numeric import WORK_CONTEXT


def round_half_up(value: Fraction, quantum: Decimal = Decimal("1")) -> Decimal:
    with localcontext(WORK_CONTEXT):
        exact = Decimal(value.numerator) / Decimal(value.denominator)
        return exact.quantize(quantum, rounding=ROUND_HALF_UP)


def cvar_exact(losses: Sequence[int], alpha: Fraction) -> Fraction:
    if not losses:
        raise ValueError("CVaR needs at least one sample")
    if not 0 <= alpha < 1:
        raise ValueError("CVaR level alpha must satisfy 0 <= alpha < 1")
    n = len(losses)
    tail = (1 - alpha) * n  # tail mass measured in samples
    remaining = tail
    total = Fraction(0)
    for loss in sorted(losses, reverse=True):
        if remaining <= 0:
            break
        weight = min(Fraction(1), remaining)
        total += weight * loss
        remaining -= weight
    return total / tail


def empirical_quantile(sorted_values: Sequence[int], p: Fraction) -> int:
    if not sorted_values or not 0 < p <= 1:
        raise ValueError("Quantile needs samples and 0 < p <= 1")
    n = len(sorted_values)
    rank = -((-p.numerator * n) // p.denominator)  # ceil(p * n)
    return sorted_values[max(rank, 1) - 1]


def mean_exact(values: Sequence[int]) -> Fraction:
    return Fraction(sum(values), len(values))


def standard_error(values: Sequence[int]) -> Decimal | None:
    """Monte Carlo standard error of the mean, sqrt(s^2 / n), paise to 2 places."""
    n = len(values)
    if n < 2:
        return None
    total = sum(values)
    # s^2 / n = (n * sum(x^2) - (sum x)^2) / (n^2 * (n - 1)), exact in integers.
    ratio = Fraction(n * sum(v * v for v in values) - total * total, n * n * (n - 1))
    with localcontext(WORK_CONTEXT):
        se = (Decimal(ratio.numerator) / Decimal(ratio.denominator)).sqrt()
        return se.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
