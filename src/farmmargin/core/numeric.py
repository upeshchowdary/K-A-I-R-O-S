"""Bounded exact decimal input independent of the caller's decimal context."""

import re
from decimal import ROUND_HALF_UP, Context, Decimal, InvalidOperation
from typing import Annotated

from pydantic import BaseModel, BeforeValidator, ConfigDict

# Inputs/derived values are bounded to avoid unbounded exponents and arithmetic DoS.
# 96 working digits safely contain products of two accepted 38-digit operands.
WORK_CONTEXT = Context(prec=96, rounding=ROUND_HALF_UP)


def exact_decimal(value: object) -> Decimal:
    if isinstance(value, bool) or not isinstance(value, (Decimal, str, int)):
        raise ValueError("Use an exact Decimal, decimal string, or integer; floats are forbidden")
    if isinstance(value, int) and abs(value) >= 10**19:
        raise ValueError("Decimal exceeds magnitude bound")
    if isinstance(value, str) and (
        len(value) > 80
        or re.fullmatch(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", value) is None
    ):
        raise ValueError("Invalid decimal representation")
    try:
        number = Decimal(value)
    except (InvalidOperation, ValueError):
        raise ValueError("Invalid decimal representation") from None
    if not number.is_finite():
        raise ValueError("Nonfinite values are forbidden")
    _, digits, exponent = number.as_tuple()
    if not isinstance(exponent, int):
        raise ValueError("Invalid decimal exponent")
    if len(digits) > 38 or exponent < -30 or exponent > 18 or number.adjusted() > 18:
        raise ValueError("Decimal exceeds 38 digits, 30 fractional places, or magnitude bound")
    return number


ExactDecimal = Annotated[Decimal, BeforeValidator(exact_decimal)]


class StrictModel(BaseModel):
    model_config = ConfigDict(
        strict=True,
        extra="forbid",
        frozen=True,
        validate_default=True,
        revalidate_instances="always",
    )
