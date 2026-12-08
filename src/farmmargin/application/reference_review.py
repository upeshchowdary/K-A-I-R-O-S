"""F03 reference data review: catalog products and label rule versions (P04 maker-checker).

Every change is an appended revision; nothing is edited in place.
- An author (operator or agronomist reviewer) posts a DRAFT. A draft never affects live checks, so
  editing an approved product does not pull it from use while the change waits for review.
- A different agronomist reviewer approves (catalog) or publishes (label) exactly the latest draft.
  The reviewer cannot change its content; the server stamps reviewer and review time. Self-review
  is refused here and again by the database trigger.
- A label review expires within MAX_REVIEW_VALIDITY; after that, checks return REVIEW_REQUIRED.
- Retiring a product or withdrawing a label fails closed (later checks cannot use it), so any
  reviewer may do it without a second person.
- A review is refused when the resulting live set would be incoherent: one GTIN or registration
  on two live products, or overlapping published label windows for one registration.
- Live = per key, the latest APPROVE/RETIRE/PUBLISH/WITHDRAW revision. Retired products are not
  loaded, so their identifiers no longer match anything (unknown identity, never approvable).

Known limit: label source hashes are reviewer-asserted; linking them to ingested official documents
waits for label-document ingestion.
"""

from datetime import datetime, timedelta
from typing import Any, Literal

from pydantic import Field

from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_hash, canonical_json
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.procurement.catalog import (
    CatalogProduct,
    ProductCatalog,
    normalize_registration,
)
from farmmargin.domain.procurement.labels import LabelRuleRegistry, LabelRuleVersion

RefKind = Literal["CATALOG_PRODUCT", "LABEL_RULE"]
RefAction = Literal["DRAFT", "APPROVE", "RETIRE", "PUBLISH", "WITHDRAW"]
AUTHOR_ROLES = frozenset({"operator", "agronomist_reviewer"})
REVIEWER_ROLES = frozenset({"agronomist_reviewer"})
MAX_REVIEW_VALIDITY = timedelta(days=366)
LIVE_ACTIONS = frozenset({"APPROVE", "RETIRE", "PUBLISH", "WITHDRAW"})
_REVIEW_STATUS: dict[str, dict[str, str]] = {
    "CATALOG_PRODUCT": {"APPROVE": "APPROVED", "RETIRE": "RETIRED"},
    "LABEL_RULE": {"PUBLISH": "PUBLISHED", "WITHDRAW": "WITHDRAWN"},
}
_ENDING = frozenset({"RETIRE", "WITHDRAW"})


class ReferenceRow(StrictModel):
    kind: RefKind
    ref_key: NonEmpty
    revision: int = Field(ge=1)
    action: RefAction
    reviews_revision: int | None = None
    document: dict[str, Any]
    actor_id: NonEmpty
    recorded_at: UTCInstant


class ReviewRejected(ValueError):
    def __init__(self, code: str, message: str, status: int = 422) -> None:
        super().__init__(message)
        self.code = code
        self.status = status


def parse(kind: str, document: dict[str, Any]) -> CatalogProduct | LabelRuleVersion:
    try:
        if kind == "CATALOG_PRODUCT":
            return CatalogProduct.model_validate_json(canonical_json(document))
        return LabelRuleVersion.model_validate_json(canonical_json(document))
    except (TypeError, ValueError) as exc:
        raise ReviewRejected("INVALID_REFERENCE", str(exc)[:300]) from None


def ref_key(doc: CatalogProduct | LabelRuleVersion) -> str:
    if isinstance(doc, CatalogProduct):
        return doc.product_id
    return f"{normalize_registration(doc.registration_no)}|{doc.label_version}"


def document_sha256(document: dict[str, Any]) -> str:
    return canonical_hash(document)


def _json[M: (CatalogProduct, LabelRuleVersion)](model: type[M], document: dict[str, Any]) -> M:
    """Strict models accept JSON forms (ISO dates, lists) only through JSON validation."""
    return model.model_validate_json(canonical_json(document))


def live_documents(rows: list[ReferenceRow]) -> dict[str, ReferenceRow]:
    live: dict[str, ReferenceRow] = {}
    for r in sorted(rows, key=lambda r: (r.ref_key, r.revision)):
        if r.action in LIVE_ACTIONS:
            live[r.ref_key] = r
    return live


def build_catalog(rows: list[ReferenceRow]) -> ProductCatalog:
    docs = [_json(CatalogProduct, r.document) for r in live_documents(rows).values()]
    return ProductCatalog([d for d in docs if d.status == "APPROVED"])


def build_label_registry(rows: list[ReferenceRow]) -> LabelRuleRegistry:
    return LabelRuleRegistry(
        [_json(LabelRuleVersion, r.document) for r in live_documents(rows).values()]
    )


def _history(rows: list[ReferenceRow], key: str) -> list[ReferenceRow]:
    mine = sorted((r for r in rows if r.ref_key == key), key=lambda r: r.revision)
    if [r.revision for r in mine] != list(range(1, len(mine) + 1)):
        raise ReviewRejected("REFERENCE_INTEGRITY", "Stored revisions are not contiguous", 500)
    return mine


def check_draft(
    kind: RefKind, rows: list[ReferenceRow], document: dict[str, Any], expected: int, role: str
) -> tuple[str, dict[str, Any]]:
    """(ref_key, stored document) for a new DRAFT revision."""
    if role not in AUTHOR_ROLES:
        raise ReviewRejected(
            "ROLE_FORBIDDEN", "Only operators and reviewers draft reference data", 403
        )
    doc = parse(kind, document)
    if doc.status != "DRAFT" or doc.reviewed_by is not None or doc.reviewed_at is not None:
        raise ReviewRejected("DRAFT_ONLY", "Drafts carry status DRAFT and no review fields")
    if isinstance(doc, LabelRuleVersion) and doc.review_valid_until is not None:
        raise ReviewRejected("DRAFT_ONLY", "Review expiry is set by the reviewer")
    key = ref_key(doc)
    if len(_history(rows, key)) != expected:
        raise ReviewRejected("REVISION_CONFLICT", "expected_revision is not the latest", 409)
    return key, doc.model_dump(mode="json")


def check_review(
    kind: RefKind,
    rows: list[ReferenceRow],
    key: str,
    revision: int,
    action: RefAction,
    *,
    actor: str,
    role: str,
    now: datetime,
    review_valid_until: datetime | None = None,
) -> dict[str, Any]:
    """Stored document for an approve/publish or retire/withdraw revision of `key`."""
    if role not in REVIEWER_ROLES:
        raise ReviewRejected("ROLE_FORBIDDEN", "Only agronomist reviewers review", 403)
    status = _REVIEW_STATUS[kind].get(action)
    if status is None:
        raise ReviewRejected("INVALID_ACTION", f"{action} does not apply to {kind}")
    history = _history(rows, key)
    if not 1 <= revision <= len(history):
        raise ReviewRejected("UNKNOWN_REVISION", "No such revision", 404)
    target = history[revision - 1]
    if action in _ENDING:
        live = live_documents(history).get(key)
        if live is None or live.action in _ENDING or live.revision != revision:
            raise ReviewRejected("NOT_LIVE", "Only the live approved revision can be ended", 409)
        document = target.document | {"status": status}
    else:
        if revision != len(history) or target.action != "DRAFT":
            raise ReviewRejected("DRAFT_SUPERSEDED", "Review only the latest draft", 409)
        if target.actor_id == actor:
            raise ReviewRejected("SELF_REVIEW", "A second person must review this draft", 403)
        document = target.document | {
            "status": status,
            "reviewed_by": actor,
            "reviewed_at": now.isoformat(),
        }
        if kind == "LABEL_RULE":
            if review_valid_until is None or not (
                now < review_valid_until <= now + MAX_REVIEW_VALIDITY
            ):
                raise ReviewRejected(
                    "INVALID_REVIEW_EXPIRY", "review_valid_until must be within 366 days"
                )
            document["review_valid_until"] = review_valid_until.isoformat()
    doc = parse(kind, document)
    after = [r for r in live_documents(rows).values() if r.ref_key != key]
    candidate = ReferenceRow(
        kind=kind,
        ref_key=key,
        revision=len(history) + 1,
        action=action,
        reviews_revision=revision,
        document=doc.model_dump(mode="json"),
        actor_id=actor,
        recorded_at=now,
    )
    try:
        if kind == "CATALOG_PRODUCT":
            build_catalog([*after, candidate])
        else:
            build_label_registry([*after, candidate])
    except ValueError as exc:
        raise ReviewRejected("REFERENCE_CONFLICT", str(exc)[:300], 409) from None
    return candidate.document
