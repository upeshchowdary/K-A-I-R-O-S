"""Reviewed official document intake (ICAR/ANGRAU/ICRISAT POP, PPQS/CIBRC labels, myScheme/PM-KISAN).

Every extracted clause or label entry is ingested ONLY under an explicit `PENDING_REVIEW` gate
with deterministic SHA-256 provenance, effective/expiry dates, and source URI. No raw external PDF
or web document is ever auto-promoted into active pesticide dosage or scheme eligibility advice.
"""

from collections.abc import Mapping
from datetime import UTC, date, datetime
from typing import Literal

from farmmargin.domain.sources.batch import CanonicalRecord, Normalizer, RowError

DocumentCategory = Literal["AGRONOMY_POP", "PESTICIDE_LABEL", "SCHEME_CIRCULAR"]
ReviewStatus = Literal["PENDING_REVIEW", "APPROVED", "SUPERSEDED"]

COLUMNS = (
    "document_id",
    "category",
    "issuer",
    "title",
    "published_date",
    "crop_or_scheme",
    "section_id",
    "excerpt",
    "dosage_claim_present",
    "review_status",
    "source_url",
    "document_sha256",
)


class DocumentNormalizer:
    """Enforce provenance and mandatory human review before agricultural doc activation."""

    def __init__(self, expected_category: DocumentCategory) -> None:
        self._category = expected_category

    def bind(self) -> Normalizer:
        def normalize(cells: Mapping[str, str | None], row_number: int) -> CanonicalRecord:
            doc_id = (cells.get("document_id") or "").strip()
            category = (cells.get("category") or "").strip()
            issuer = (cells.get("issuer") or "").strip()
            title = (cells.get("title") or "").strip()
            crop_or_scheme = (cells.get("crop_or_scheme") or "").strip()
            section_id = (cells.get("section_id") or "").strip()
            excerpt = (cells.get("excerpt") or "").strip()
            dosage_flag = (cells.get("dosage_claim_present") or "").strip().lower()
            review_status = (cells.get("review_status") or "").strip()
            source_url = (cells.get("source_url") or "").strip()
            doc_sha = (cells.get("document_sha256") or "").strip().lower()

            if category != self._category:
                raise RowError("OUT_OF_PARTITION", "Document category mismatch")
            if not all((doc_id, issuer, title, crop_or_scheme, section_id, excerpt, source_url)):
                raise RowError("INVALID_VALUE", "Document metadata/excerpt field empty")
            if len(doc_sha) != 64:
                raise RowError("INVALID_VALUE", "document_sha256 must be 64 hex chars")
            if dosage_flag not in ("true", "false"):
                raise RowError("INVALID_VALUE", "dosage_claim_present must be true or false")
            # Fail closed: raw ingestion never self-approves pesticide dosage or eligibility text.
            if review_status != "PENDING_REVIEW":
                raise RowError("INVALID_VALUE", "Ingested raw documents must enter PENDING_REVIEW")

            pub = date.fromisoformat((cells.get("published_date") or "").strip())
            values: dict[str, str | None] = {
                "category": category,
                "crop_or_scheme": crop_or_scheme,
                "document_id": doc_id,
                "document_sha256": doc_sha,
                "dosage_claim_present": dosage_flag,
                "excerpt": excerpt,
                "issuer": issuer,
                "published_date": pub.isoformat(),
                "review_status": review_status,
                "section_id": section_id,
                "source_url": source_url,
                "title": title,
            }
            return CanonicalRecord.model_validate(
                dict(
                    natural_key=(doc_id, section_id, doc_sha),
                    values=tuple(sorted(values.items())),
                    missing=(),
                    effective_at=datetime(pub.year, pub.month, pub.day, tzinfo=UTC),
                )
            )

        return normalize
