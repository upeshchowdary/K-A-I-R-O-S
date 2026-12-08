"""OCR/receipt drafts (F07-T03): a draft never posts until a person confirms every money field."""

from typing import Any, Literal

from pydantic import Field

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import StrictModel

REQUIRED_FIELDS: tuple[str, ...] = ("amount_paise", "category", "occurred_on", "season_id")


class DraftNotConfirmed(ValueError):
    """422: draft still has unconfirmed or uncertain fields; it cannot be posted."""


class DraftField(StrictModel):
    value: str | int
    confidence: Literal["HIGH", "LOW"]
    confirmed: bool = False


class ReceiptDraft(StrictModel):
    draft_id: NonEmpty
    document_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    fields: dict[str, DraftField]
    status: Literal["DRAFT"] = "DRAFT"

    def posting_payload(self, *, confirmed_by: str) -> dict[str, Any]:
        """Return an EXPENSE_POSTED payload only when every required field is confirmed."""
        if not confirmed_by:
            raise DraftNotConfirmed("Confirmation requires an identified person")
        missing = [k for k in REQUIRED_FIELDS if k not in self.fields]
        pending = [k for k, f in self.fields.items() if not f.confirmed]
        if missing or pending:
            raise DraftNotConfirmed(f"Missing {missing}; unconfirmed {sorted(pending)}")
        payload: dict[str, Any] = {k: f.value for k, f in self.fields.items()}
        payload["document_sha256"] = self.document_sha256
        return payload
