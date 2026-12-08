"""Reviewed document intake adapter for official agronomy guides, PPQS labels, and schemes."""

import hashlib
import json
import re
from pathlib import Path
from typing import Annotated

import yaml
from pydantic import Field

from farmmargin.core.numeric import StrictModel
from farmmargin.domain.sources.batch import (
    Normalizer,
    ParsedTable,
    PartitionKey,
    RawPayload,
    SourceFetchError,
)
from farmmargin.domain.sources.documents import COLUMNS, DocumentCategory, DocumentNormalizer
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.infrastructure.providers.http import FetchRequest, check_egress


class DocumentSourceConfig(StrictModel):
    source_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
    category: DocumentCategory
    issuer: str
    document_id: str
    title: str
    crop_or_scheme: str
    published_date: str
    document_url: Annotated[str, Field(pattern=r"^https://[^?#].*$")]
    dosage_claim_present: bool = False


def load_document_config(path: Path) -> DocumentSourceConfig:
    return DocumentSourceConfig.model_validate(
        yaml.safe_load(path.read_text("utf-8")), strict=False
    )


def _strip_tags(text: str) -> str:
    cleaned = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", text)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


class ReviewedDocumentAdapter:
    """Fetch official PDF/HTML/JSON circulars and emit PENDING_REVIEW provenance records."""

    def __init__(self, manifest: SourceManifest, config: DocumentSourceConfig) -> None:
        if tuple(f.name for f in manifest.fields) != COLUMNS:
            raise ValueError(f"Manifest fields must be {COLUMNS}")
        check_egress(manifest, config.document_url)
        self._manifest = manifest
        self._config = config
        self._normalizer = DocumentNormalizer(config.category)

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    def request(self, key: PartitionKey) -> FetchRequest:
        if key.source_id != self._manifest.source_id:
            raise ValueError("Partition belongs to another source")
        if key.partition != self._config.document_id:
            raise ValueError(f"Partition must equal document_id {self._config.document_id!r}")
        return FetchRequest(url=self._config.document_url)

    def parse(self, payload: RawPayload) -> ParsedTable:
        digest = payload.sha256 or hashlib.sha256(payload.content).hexdigest()
        media = payload.media_type or "application/pdf"
        if media == "application/pdf":
            # Binary PDF keeps cryptographic checksum + intake summary pending human review.
            excerpt = f"Verified PDF payload ({len(payload.content)} bytes) queued for human expert extraction."
        elif media == "application/json":
            try:
                doc = json.loads(payload.content)
                excerpt = json.dumps(doc, ensure_ascii=False)[:1000]
            except ValueError as exc:
                raise SourceFetchError("CONTENT_REJECTED", "Malformed JSON document") from exc
        else:
            excerpt = _strip_tags(payload.content.decode("utf-8", errors="replace"))[:1000] or (
                f"Document payload ({len(payload.content)} bytes) queued for human review."
            )
        row = (
            self._config.document_id,
            self._config.category,
            self._config.issuer,
            self._config.title,
            self._config.published_date,
            self._config.crop_or_scheme,
            "sec-001",
            excerpt,
            "true" if self._config.dosage_claim_present else "false",
            "PENDING_REVIEW",
            self._config.document_url,
            digest,
        )
        return ParsedTable(columns=COLUMNS, rows=(row,))

    def normalizer(self, key: PartitionKey) -> Normalizer:
        return self._normalizer.bind()
