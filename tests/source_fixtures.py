"""Synthetic source fixture shared by unit and DB tests. Test-only; never a live source."""

from collections.abc import Mapping
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from farmmargin.domain.sources.batch import CanonicalRecord, RowError
from farmmargin.domain.sources.manifest import SourceManifest

T0 = datetime(2026, 12, 6, 6, 0, tzinfo=UTC)
HOST = "fixtures.farmmargin.invalid"


def manifest(**overrides: Any) -> SourceManifest:
    data: dict[str, Any] = dict(
        schema_version="1", source_id="synthetic_market", title="Synthetic market fixture",
        authority="Test fixture (synthetic)", status="SYNTHETIC_FIXTURE", blockers=(),
        owner="engineering", license_ref="synthetic-test-only", redistribution="NOT_PERMITTED",
        permitted_purposes=("tests",), egress_hosts=(HOST,), media_types=("text/csv",),
        max_bytes=4096,
        fields=(
            dict(name="market", kind="text", required=True),
            dict(name="date", kind="date", required=True),
            dict(name="modal", kind="decimal", unit="INR/quintal", required=True),
            dict(name="arrivals", kind="decimal", unit="tonne", required=False),
        ),
        natural_key=("market", "date"), refresh="daily", stale_after_seconds=172800,
        max_rejected_fraction="0.5", allows_future_effective=False, last_verified_at=None,
    )  # fmt: skip
    data.update(overrides)
    return SourceManifest.model_validate(data, strict=False)


def normalize(cells: Mapping[str, str | None], row: int) -> CanonicalRecord:
    modal = Decimal(cells["modal"] or "")
    if modal < 0:
        raise RowError("INVALID_VALUE")
    arrivals = cells["arrivals"]
    return CanonicalRecord(
        natural_key=(cells["market"] or "", cells["date"] or ""),
        values=(("arrivals_t", arrivals), ("modal_inr_per_kg", str(modal / 100))),
        missing=(("arrivals_t", "NOT_REPORTED"),) if arrivals is None else (),
        effective_at=datetime.fromisoformat(f"{cells['date']}T00:00:00+05:30"),
    )
