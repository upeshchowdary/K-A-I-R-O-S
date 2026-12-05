"""Unit and property tests for core clock, correlation IDs, and §5.2 error envelopes."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta, timezone

import pytest
from hypothesis import given
from hypothesis import strategies as st

from farmmargin.core.clock import FixedClock, SystemClock, local_india_date, to_utc
from farmmargin.core.errors import FieldErrorDetail, build_error_envelope
from farmmargin.core.ids import is_valid_correlation_id, new_correlation_id, resolve_correlation_id


@pytest.mark.unit
def test_system_and_fixed_clock_are_utc_aware() -> None:
    now = SystemClock().now_utc()
    assert now.tzinfo is UTC

    ist = timezone(timedelta(hours=5, minutes=30))
    # 2026-12-05 20:00 UTC == 2026-12-06 01:30 IST (verifies UTC vs Asia/Kolkata calendar date)
    fixed = FixedClock(datetime(2026, 12, 6, 1, 30, tzinfo=ist))
    utc_val = fixed.now_utc()
    assert utc_val.tzinfo is UTC
    assert utc_val.date() == date(2026, 12, 5)
    assert local_india_date(utc_val) == date(2026, 12, 6)


@pytest.mark.unit
def test_naive_datetime_rejected() -> None:
    naive = datetime(2026, 12, 5, 12, 0)
    with pytest.raises(ValueError):
        FixedClock(naive)
    with pytest.raises(ValueError):
        to_utc(naive)


@pytest.mark.unit
def test_correlation_ids_validate_and_reject_unsafe_headers() -> None:
    cid = new_correlation_id()
    assert is_valid_correlation_id(cid)
    assert resolve_correlation_id("req-abc-1234") == "req-abc-1234"
    # Unsafe CRLF / spaces / short IDs replaced cleanly
    generated = resolve_correlation_id("bad\r\ninjection")
    assert generated != "bad\r\ninjection"
    assert is_valid_correlation_id(generated)


@pytest.mark.property
@given(
    code=st.from_regex(r"[A-Z0-9_]{3,32}", fullmatch=True),
    msg=st.text(min_size=1, max_size=120).filter(lambda s: bool(s.strip())),
    retryable=st.booleans(),
)
def test_error_envelope_matches_master_schema(code: str, msg: str, retryable: bool) -> None:
    trace_id = new_correlation_id()
    env = build_error_envelope(
        code=code,
        message=msg,
        trace_id=trace_id,
        retryable=retryable,
        field_errors=[FieldErrorDetail(field="mode", code="invalid", message="invalid mode")],
    )
    dumped = env.model_dump()
    assert set(dumped.keys()) == {"error"}
    assert set(dumped["error"].keys()) == {
        "code",
        "message",
        "retryable",
        "field_errors",
        "trace_id",
    }
    assert dumped["error"]["trace_id"] == trace_id
