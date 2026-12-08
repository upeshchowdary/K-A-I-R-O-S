"""F11 reviewed scheme rule store and farmer screening. All rules here are SYNTHETIC."""

import json
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from pydantic import ValidationError
from pydantic_core import to_json
from test_scheme_eligibility import NOW, _version  # type: ignore[import-not-found]

from farmmargin.application.reference_review import (
    ReferenceRow,
    ReviewRejected,
    build_scheme_registry,
    check_draft,
    check_review,
)
from farmmargin.application.schemes import (
    ScreeningRejected,
    StatedFact,
    catalogue,
    farmer_facts,
    rule_still_current,
    screen,
)
from farmmargin.core.contracts import canonical_hash

pytestmark = pytest.mark.unit
AUTHOR, REVIEWER = "member-author", "member-reviewer"


def _draft(ver: str, cutoff: str, start: str, end: str | None = None, **over: Any) -> Any:
    doc = _version(
        ver,
        cutoff,
        start,
        end,
        status="DRAFT",
        reviewed_by=None,
        reviewed_at=None,
        review_valid_until=None,
        **over,
    )
    return json.loads(to_json(doc))  # as the API receives it


def _publish(rows: list[ReferenceRow], doc: dict[str, Any], at: datetime = NOW) -> None:
    key, stored = check_draft("SCHEME_RULE", rows, doc, _count(rows, doc), "agronomist_reviewer")
    rows.append(_row(key, len([r for r in rows if r.ref_key == key]) + 1, "DRAFT", stored, AUTHOR))
    rev = rows[-1].revision
    published = check_review(
        "SCHEME_RULE",
        rows,
        key,
        rev,
        "PUBLISH",
        actor=REVIEWER,
        role="agronomist_reviewer",
        now=at,
        review_valid_until=at + timedelta(days=300),
    )
    rows.append(_row(key, rev + 1, "PUBLISH", published, REVIEWER, rev))


def _count(rows: list[ReferenceRow], doc: dict[str, Any]) -> int:
    return sum(1 for r in rows if r.ref_key == f"{doc['scheme_id']}|{doc['version']}")


def _row(
    key: str, rev: int, action: Any, doc: dict[str, Any], actor: str, reviews: int | None = None
) -> ReferenceRow:
    return ReferenceRow(
        kind="SCHEME_RULE",
        ref_key=key,
        revision=rev,
        action=action,
        reviews_revision=reviews,
        document=doc,
        actor_id=actor,
        recorded_at=NOW,
    )


def _code(fn: Any, *args: Any, **kw: Any) -> str:
    with pytest.raises((ReviewRejected, ScreeningRejected)) as exc:
        fn(*args, **kw)
    err = exc.value
    assert isinstance(err, (ReviewRejected, ScreeningRejected))
    return err.code


def _stated(**stated: Any) -> list[StatedFact]:
    return [
        StatedFact(name=k, value=v[0], unit=v[1])
        if isinstance(v, tuple)
        else StatedFact(name=k, value=v)
        for k, v in stated.items()
    ]


def _facts(**stated: Any) -> list[Any]:
    return farmer_facts(_stated(**stated), NOW)


def _screen(rows: list[ReferenceRow], at: datetime = NOW, lang: Any = "en", **stated: Any) -> Any:
    return screen(
        build_scheme_registry(rows),
        tenant_id="t-1",
        scheme_id="synthetic-toy",
        facts=farmer_facts(_stated(**stated), at),
        language=lang,
        check_id="c-1",
        now=at,
    )


def test_scheme_rules_are_published_by_a_second_person_and_checked() -> None:
    rows: list[ReferenceRow] = []
    doc = _draft("v1", "2", "2025-01-01", "2025-07-01")
    key, stored = check_draft("SCHEME_RULE", rows, doc, 0, "operator")
    assert key == "synthetic-toy|v1" and stored == doc  # the reviewer's JSON, units as written
    rows.append(_row(key, 1, "DRAFT", stored, AUTHOR))
    assert _code(
        check_review,
        "SCHEME_RULE",
        rows,
        key,
        1,
        "PUBLISH",
        actor=AUTHOR,
        role="agronomist_reviewer",
        now=NOW,
        review_valid_until=NOW + timedelta(days=30),
    ) == ("SELF_REVIEW")
    assert (
        _code(
            check_review,
            "SCHEME_RULE",
            rows,
            key,
            1,
            "PUBLISH",
            actor=REVIEWER,
            role="agronomist_reviewer",
            now=NOW,
        )
        == "INVALID_REVIEW_EXPIRY"
    )
    for bad in (
        doc | {"status": "PUBLISHED"},
        doc | {"rule_sha256": "0" * 64},
        doc | {"scheme_id": "Synthetic Toy"},  # not URL-safe
        doc | {"titles": {"te": "only telugu"}},
        doc | {"application_url": "https://pmkisan.gov.in.evil.example/apply"},
        doc | {"rule": {"op": "MATCHES", "fact": "state_code", "value": ".*"}},
    ):
        assert _code(check_draft, "SCHEME_RULE", rows, bad, 1, "operator") in (
            "DRAFT_ONLY",
            "INVALID_REFERENCE",
        ), bad
    assert _code(check_draft, "SCHEME_RULE", rows, doc, 1, "farmer") == "ROLE_FORBIDDEN"

    rows = []
    _publish(rows, doc)
    overlap = _draft("v2", "3", "2025-06-01")  # overlaps v1's window
    assert _code(_publish, rows, overlap) == "REFERENCE_CONFLICT"
    wrong = _draft("v2", "3", "2025-07-01")
    wrong["boundary_tests"][0]["expect"] = "FALSE"  # truth table disagrees with the rule
    assert _code(_publish, rows, wrong) == "REFERENCE_CONFLICT"
    _publish(rows, _draft("v2", "3", "2025-07-01"))  # amendment from 1 July
    assert {v.version for v in build_scheme_registry(rows).versions} == {"v1", "v2"}


def test_farmer_facts_are_typed_stamped_and_minimal() -> None:
    facts = _facts(cultivable_land_area=("4.942", "acre"), state_code="IN-AP", is_landholder=True)
    assert {f.provenance for f in facts} == {"FARMER_CONFIRMED"}  # a client cannot claim VERIFIED
    assert str(facts[0].value) == "4.942" and facts[0].unit == "acre"
    for stated, code in (
        (dict(aadhaar_number="1234"), "INVALID_FACT"),  # not whitelisted
        (dict(cultivable_land_area=("2", "bigha")), "INVALID_FACT"),  # no exact conversion
        (dict(cultivable_land_area="2"), "INVALID_FACT"),  # an area needs its unit
        (dict(cultivable_land_area=("-1", "acre")), "INVALID_FACT"),
        (dict(farmer_age_years="forty"), "INVALID_FACT"),
        (dict(is_landholder="yes"), "INVALID_FACT"),  # booleans are true/false
        (dict(state_code="AP"), "INVALID_FACT"),  # ISO form IN-AP
    ):
        assert _code(_facts, **stated) == code, stated
    dup = [StatedFact(name="state_code", value="IN-AP")] * 2
    assert _code(farmer_facts, dup, NOW) == "DUPLICATE_FACT"
    with pytest.raises(ValidationError):  # floats and provenance claims never parse
        StatedFact.model_validate_json('{"name":"farmer_age_years","value":40.5}')
    with pytest.raises(ValidationError):
        StatedFact.model_validate_json(
            '{"name":"is_landholder","value":true,"provenance":"VERIFIED"}'
        )


def test_screening_three_states_region_and_ist_dates() -> None:
    rows: list[ReferenceRow] = []
    at = datetime(2025, 3, 1, 6, 0, tzinfo=UTC)
    _publish(rows, _draft("v1", "2", "2025-01-01", "2025-04-01"), at)
    _publish(rows, _draft("v2", "3", "2025-04-01"), at)
    land = dict(state_code="IN-AP", is_institutional_landholder=False)

    ok = _screen(rows, at, cultivable_land_area=("4.942", "acre"), district_code="D-1", **land)
    assert ok.eligibility.outcome == "LIKELY_ELIGIBLE_BY_RULES" and ok.eligibility.version == "v1"
    assert {f.name for f in ok.facts_used} == {
        "state_code",
        "cultivable_land_area",
        "is_institutional_landholder",
    }  # district_code is not read by the rule, so it is not kept
    over = _screen(rows, at, cultivable_land_area=("5", "acre"), **land)
    assert over.eligibility.outcome == "NOT_ELIGIBLE_BY_RULES"
    gap = _screen(rows, at, state_code="IN-AP", cultivable_land_area=("2", "acre"))
    assert gap.eligibility.outcome == "UNKNOWN"
    assert gap.eligibility.ask_for == ("is_institutional_landholder",)
    other = _screen(rows, at, state_code="IN-TG")
    assert other.eligibility.reason == "NO_CURRENT_RULE_FOR_DATE_OR_GEOGRAPHY"
    nostate = _screen(rows, at, cultivable_land_area=("2", "acre"))
    assert nostate.eligibility.reason == "STATE_NEEDED"
    assert nostate.eligibility.ask_for == ("state_code",)

    # 31 March 19:00 UTC is 1 April 00:30 in India: the April amendment (3 ha) applies.
    midnight = datetime(2025, 3, 31, 19, 0, tzinfo=UTC)
    five_acres = dict(cultivable_land_area=("5", "acre"), **land)  # 2.02 ha
    amended = _screen(rows, midnight, lang="te", **five_acres)
    assert amended.eligibility.version == "v2"
    assert amended.eligibility.outcome == "LIKELY_ELIGIBLE_BY_RULES"
    assert amended.title == "కృత్రిమ పరీక్ష పథకం" and "3" in (amended.criteria or "")
    reg = build_scheme_registry(rows)
    assert not rule_still_current(reg, over, midnight)  # the rule behind it was amended
    assert rule_still_current(reg, amended, midnight)
    assert not rule_still_current(reg, amended, midnight + timedelta(days=400))  # review lapsed

    assert canonical_hash(amended)  # audit hashing covers calendar dates
    listed = catalogue(reg, state="IN-AP", language="en", now=midnight)
    assert [(s.scheme_id, s.version) for s in listed] == [("synthetic-toy", "v2")]
    assert catalogue(reg, state="IN-TG", language="en", now=midnight) == []
    assert _code(
        screen,
        reg,
        tenant_id="t-1",
        scheme_id="no-such-scheme",
        facts=[],
        language="en",
        check_id="c",
        now=at,
    ) == ("UNKNOWN_SCHEME")
