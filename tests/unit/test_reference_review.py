"""F03 reference maker-checker. Every product, registration and label here is SYNTHETIC."""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest

from farmmargin.application.reference_review import (
    ReferenceRow,
    RefKind,
    ReviewRejected,
    build_catalog,
    build_label_registry,
    check_draft,
    check_review,
)
from farmmargin.domain.procurement import IdentityObservation

pytestmark = pytest.mark.unit
NOW = datetime(2026, 7, 10, 9, 0, tzinfo=UTC)
AUTHOR, REVIEWER, OTHER = "m-operator", "m-reviewer", "m-reviewer-2"


def _gtin(body: str) -> str:
    total = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return body + str((10 - total % 10) % 10)


def pack(v: str, unit: str = "kg") -> dict[str, Any]:
    dim = "mass" if unit in {"kg", "g"} else "volume"
    return {
        "original_value": v,
        "original_unit": unit,
        "value": v,
        "unit": unit,
        "dimension": dim,
        "source": "observed",
        "package_weight": None,
    }


def product(pid: str = "syn-fert-1", gtin: str = "890000000002", **kw: Any) -> dict[str, Any]:
    return {
        "product_id": pid,
        "brand": "SynFert",
        "name": "Syn Urea 46",
        "category": "FERTILIZER",
        "gtins": [_gtin(gtin)],
        "pack_sizes": [pack("45")],
        "status": "DRAFT",
    } | kw


def label(version: str = "L1", start: str = "2026-01-01", **kw: Any) -> dict[str, Any]:
    return {
        "registration_no": "CIR-SYN-0001",
        "label_version": version,
        "regulatory_status": "REGISTERED",
        "effective_from": start,
        "status": "DRAFT",
        "sources": [
            {
                "url": "https://ppqs.gov.in/syn-label",
                "authority": "CIB&RC",
                "document_sha256": "a" * 64,
                "retrieved_at": "2026-07-01T00:00:00Z",
            }
        ],
        "uses": [{"crop_id": "paddy", "targets": ["stem_borer"]}],
    } | kw


class Log:
    """Applies the rules the API applies and keeps the appended rows."""

    def __init__(self, kind: RefKind) -> None:
        self.kind = kind
        self.rows: list[ReferenceRow] = []

    def _append(
        self, key: str, action: Any, doc: dict[str, Any], actor: str, reviews: int | None
    ) -> tuple[str, int]:
        rev = 1 + sum(1 for r in self.rows if r.ref_key == key)
        self.rows.append(
            ReferenceRow(
                kind=self.kind,
                ref_key=key,
                revision=rev,
                action=action,
                reviews_revision=reviews,
                document=doc,
                actor_id=actor,
                recorded_at=NOW,
            )
        )
        return key, rev

    def draft(
        self, doc: dict[str, Any], expected: int = 0, actor: str = AUTHOR, role: str = "operator"
    ) -> tuple[str, int]:
        key, stored = check_draft(self.kind, self.rows, doc, expected, role)
        return self._append(key, "DRAFT", stored, actor, None)

    def review(
        self, key: str, rev: int, action: Any, actor: str = REVIEWER, **kw: Any
    ) -> tuple[str, int]:
        stored = check_review(
            self.kind,
            self.rows,
            key,
            rev,
            action,
            actor=actor,
            role=kw.pop("role", "agronomist_reviewer"),
            now=NOW,
            **kw,
        )
        return self._append(key, action, stored, actor, rev)


def _code(fn: Any, *a: Any, **kw: Any) -> str:
    with pytest.raises(ReviewRejected) as err:
        fn(*a, **kw)
    return err.value.code


def _scan(log: Log, gtin: str) -> str:
    obs = IdentityObservation(source="BARCODE_SCAN", gtin=_gtin(gtin))
    return build_catalog(log.rows).identify(obs).status


def test_draft_is_invisible_until_a_second_person_approves() -> None:
    log = Log("CATALOG_PRODUCT")
    key, rev = log.draft(product())
    assert _scan(log, "890000000002") == "NOT_FOUND"
    assert _code(log.review, key, rev, "APPROVE", actor=AUTHOR) == "SELF_REVIEW"
    assert _code(log.review, key, rev, "APPROVE", role="operator") == "ROLE_FORBIDDEN"
    assert _code(log.draft, product(), role="farmer") == "ROLE_FORBIDDEN"
    log.review(key, rev, "APPROVE")
    assert _scan(log, "890000000002") == "EXACT"
    approved = log.rows[-1].document
    assert approved["status"] == "APPROVED" and approved["reviewed_by"] == REVIEWER


def test_drafts_cannot_smuggle_review_or_skip_revisions() -> None:
    log = Log("CATALOG_PRODUCT")
    assert _code(log.draft, product(status="APPROVED")) in {"DRAFT_ONLY", "INVALID_REFERENCE"}
    assert _code(log.draft, product(reviewed_by="me")) == "DRAFT_ONLY"
    assert _code(log.draft, product(gtins=["8900000000020"])) == "INVALID_REFERENCE"  # bad check
    log.draft(product())
    assert _code(log.draft, product(), expected=0) == "REVISION_CONFLICT"  # stale editor


def test_editing_an_approved_product_keeps_the_old_one_live_until_reviewed() -> None:
    log = Log("CATALOG_PRODUCT")
    key, rev = log.draft(product())
    log.review(key, rev, "APPROVE")
    key, r3 = log.draft(product(pack_sizes=[pack("50")]), expected=2)
    assert _scan(log, "890000000002") == "EXACT"  # still the reviewed 45 kg entry
    key, r4 = log.draft(product(pack_sizes=[pack("25")]), expected=3)
    assert _code(log.review, key, r3, "APPROVE") == "DRAFT_SUPERSEDED"
    log.review(key, r4, "APPROVE", actor=OTHER)
    live = build_catalog(log.rows).get("syn-fert-1")
    assert live is not None and str(live.pack_sizes[0].value) == "25"


def test_conflicting_barcode_is_refused_and_retired_product_stops_matching() -> None:
    log = Log("CATALOG_PRODUCT")
    a, ra = log.draft(product("syn-a"))
    log.review(a, ra, "APPROVE")
    b, rb = log.draft(product("syn-b", brand="Other"))  # same GTIN on another product
    assert _code(log.review, b, rb, "APPROVE") == "REFERENCE_CONFLICT"
    assert _code(log.review, a, ra, "RETIRE") == "NOT_LIVE"  # names the draft, not live row
    log.review(a, 2, "RETIRE", actor=AUTHOR, role="agronomist_reviewer")
    assert _scan(log, "890000000002") == "NOT_FOUND"
    assert _code(log.review, a, 2, "RETIRE") == "NOT_LIVE"
    log.review(b, rb, "APPROVE")  # barcode now free for the corrected entry
    assert _scan(log, "890000000002") == "EXACT"


def test_label_publish_needs_bounded_expiry_and_no_overlap() -> None:
    log = Log("LABEL_RULE")
    key, rev = log.draft(label())
    assert key == "CIRSYN0001|L1"
    # Same registration typed differently is the same entry, not a second unreviewed one.
    assert _code(log.draft, label(registration_no="cir syn 0001")) == "REVISION_CONFLICT"
    assert _code(log.draft, label(review_valid_until="2027-01-01T00:00:00Z")) == "DRAFT_ONLY"
    assert _code(log.review, key, rev, "PUBLISH") == "INVALID_REVIEW_EXPIRY"
    far = NOW + timedelta(days=400)
    assert _code(log.review, key, rev, "PUBLISH", review_valid_until=far) == "INVALID_REVIEW_EXPIRY"
    assert _code(log.review, key, rev, "APPROVE") == "INVALID_ACTION"
    log.review(key, rev, "PUBLISH", review_valid_until=NOW + timedelta(days=180))
    current, why = build_label_registry(log.rows).current("CIR-SYN-0001", date(2026, 7, 10))
    assert current is not None and why is None and current.reviewed_by == REVIEWER
    k2, r2 = log.draft(label("L2", "2026-06-01"))
    until = NOW + timedelta(days=90)
    assert _code(log.review, k2, r2, "PUBLISH", review_valid_until=until) == "REFERENCE_CONFLICT"
    log.review(key, 2, "WITHDRAW")  # banned or superseded label: fail closed
    _, why = build_label_registry(log.rows).current("CIR-SYN-0001", date(2026, 7, 10))
    assert why == "LABEL_VERSION_WITHDRAWN"
    log.review(k2, r2, "PUBLISH", review_valid_until=until)
    current, _ = build_label_registry(log.rows).current("CIR-SYN-0001", date(2026, 7, 10))
    assert current is not None and current.label_version == "L2"
