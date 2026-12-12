"""Journal codec: exact round trips of the orchestrator's real types, and strict refusals."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal
from types import MappingProxyType
from typing import Any

import pytest

from farmmargin.intelligence.graph import journal_codec as jc
from farmmargin.intelligence.graph.orchestrator import (
    ActionRef,
    Answer,
    AnswerOrigin,
    AnswerValue,
    Node,
    OutcomeKind,
    Reason,
    TurnOutcome,
    _Final,
)
from farmmargin.intelligence.graph.state import AgentState, ApprovalState, FactRef
from farmmargin.intelligence.mcp.facade import Envelope
from farmmargin.intelligence.providers.gateway import Attempt, Completion, Outcome, Status

pytestmark = pytest.mark.unit
IST = timezone(timedelta(hours=5, minutes=30))
AT = datetime(2026, 12, 12, 6, 0, tzinfo=UTC)


def state() -> AgentState:
    return AgentState(
        request_id="r-1",
        tenant_id="t-1",
        actor_id="a-1",
        trace_id="tr-1",
        farm_id="f-1",
        facts=(FactRef("k", '{"v":1}', 3, "advice"),),
        source_versions=(("src", "v1"),),
        approval_state=ApprovalState.NONE,
        approval_expires_at=AT,
    )


def final() -> _Final:
    answer = Answer(
        AnswerOrigin.SERVICE,
        "T_MARGIN",
        (AnswerValue("margin_paise", 12500), AnswerValue("area", Decimal("1.50"), "acre")),
        "en",
        ("ev-1",),
        "text",
    )
    out = TurnOutcome(
        OutcomeKind.ANSWERED,
        Reason.OK_SERVICE,
        state(),
        (Node.A00, Node.A01),
        answer=answer,
        action=ActionRef("act-1", "a" * 64, AT.astimezone(IST)),
        steps=2,
    )
    return _Final("fp", out)


def test_final_outcome_round_trips_exactly_with_decimal_and_time() -> None:
    f = final()
    back = jc.decode(jc.encode(f))
    assert back == f
    assert isinstance(back, _Final)
    value = back.outcome.answer.values[1].value  # type: ignore[union-attr]
    assert value == Decimal("1.50") and str(value) == "1.50"  # trailing zero kept
    assert back.outcome.action.expires_at.utcoffset() == timedelta(hours=5, minutes=30)  # type: ignore[union-attr]
    assert isinstance(back.outcome.answer.values[0].value, int)  # type: ignore[union-attr]


def test_model_outcome_and_tool_envelope_round_trip() -> None:
    o = Outcome(
        Status.OK, Completion("draft", 10, 5), "m1", (Attempt("m1", "OK"),), (("r", 1),), "PERSONAL"
    )
    assert jc.decode(jc.encode(o)) == o
    env = Envelope(
        "OK",
        MappingProxyType({"price": Decimal("12.50"), "rows": (1, 2), "at": AT, "n": None}),
        ("ev-1",),
        AT,
        AT + timedelta(hours=1),
        {"q": "ok"},
        (),
        "tr-1",
    )
    back = jc.decode(jc.encode(env))
    assert back == env
    assert isinstance(back, Envelope) and back.data is not None
    assert isinstance(back.data["rows"], tuple) and back.data["price"] == Decimal("12.50")
    none_data = Envelope("ERROR", None, (), None, None, {}, ("E",), "tr-1")
    assert jc.decode(jc.encode(none_data)) == none_data


def test_encoding_is_canonical() -> None:
    assert jc.encode(final()) == jc.encode(final())
    assert json.loads(jc.encode(final()))["type"] == "_Final"


@pytest.mark.parametrize(
    ("make", "code"),
    [
        (lambda: Envelope("OK", {"x": 1.5}, (), None, None, {}, (), "t"), "FLOAT_REFUSED"),
        (lambda: Envelope("OK", {"$d": "1"}, (), None, None, {}, (), "t"), "BAD_KEY"),
        (
            lambda: Envelope("OK", {"x": Decimal("NaN")}, (), None, None, {}, (), "t"),
            "NON_FINITE",
        ),
        (
            lambda: Envelope("OK", None, (), datetime(2026, 1, 1), None, {}, (), "t"),
            "NAIVE_TIME",
        ),
        (lambda: Envelope("OK", {"x": object()}, (), None, None, {}, (), "t"), "UNSUPPORTED_TYPE"),
        (lambda: AnswerValue("n", 1), "UNREGISTERED_TYPE"),
    ],
)
def test_unsafe_values_are_refused_on_the_way_in(make, code: str) -> None:  # type: ignore[no-untyped-def]
    with pytest.raises(jc.JournalCodecError) as e:
        jc.encode(make())
    assert str(e.value) == code


def _doc(f: _Final) -> dict[str, Any]:
    doc: dict[str, Any] = json.loads(jc.encode(f))
    return doc


def _bytes(d: object) -> bytes:
    return json.dumps(d).encode()


def test_tampered_or_mistyped_stored_bytes_are_refused() -> None:
    good = _doc(final())
    cases = {}
    d = json.loads(json.dumps(good))
    d["v"]["extra"] = 1
    cases["UNKNOWN_FIELD"] = d
    d = json.loads(json.dumps(good))
    del d["v"]["fingerprint"]
    cases["MISSING_FIELD"] = d
    d = json.loads(json.dumps(good))
    d["v"]["fingerprint"] = 7
    cases["TYPE_MISMATCH"] = d
    d = json.loads(json.dumps(good))
    d["type"] = "Nope"
    cases["UNREGISTERED_TYPE"] = d
    d = json.loads(json.dumps(good))
    d["v"]["outcome"]["kind"]["v"] = "SHRUG"
    cases["UNKNOWN_ENUM"] = d
    d = json.loads(json.dumps(good))
    d["v"]["outcome"]["steps"] = True
    cases["TYPE_MISMATCH2"] = d
    for name, doc in cases.items():
        with pytest.raises(jc.JournalCodecError):
            jc.decode(_bytes(doc))
        assert name
    raw = jc.encode(final()).decode().replace('"steps":2', '"steps":2.0').encode()
    with pytest.raises(jc.JournalCodecError):  # a float in stored bytes is never read back
        jc.decode(raw)
    with pytest.raises(jc.JournalCodecError):
        jc.decode(b"not json")
    with pytest.raises(jc.JournalCodecError):
        jc.decode(b"x" * (jc.MAX_BYTES + 1))


def test_a_naive_stored_time_is_refused() -> None:
    d = _doc(final())
    d["v"]["outcome"]["action"]["expires_at"] = {"$t": "2026-12-12T06:00:00"}
    with pytest.raises(jc.JournalCodecError):
        jc.decode(_bytes(d))
