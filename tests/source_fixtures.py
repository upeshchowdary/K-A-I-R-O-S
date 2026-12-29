"""Synthetic source fixture shared by unit and DB tests. Test-only; never a live source."""

from collections.abc import Mapping
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

from farmmargin.domain.sources.batch import AliasEntry, AliasMap, CanonicalRecord, RowError
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.domain.sources.market import MarketClosure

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


def market_manifest(**overrides: Any) -> SourceManifest:
    """Synthetic mandi-price layout: dd/mm/yyyy dates, INR/quintal prices, tonne arrivals."""
    data: dict[str, Any] = dict(
        source_id="synthetic_mandi", title="Synthetic mandi price fixture",
        fields=(
            dict(name="state", kind="text", required=True, role="state"),
            dict(name="district", kind="text", required=True, role="district"),
            dict(name="market", kind="text", required=True, role="market"),
            dict(name="commodity", kind="text", required=True, role="commodity"),
            dict(name="variety", kind="text", required=False, role="variety"),
            dict(name="date", kind="date", required=True, role="market_date", format="dd/mm/yyyy"),
            dict(name="min", kind="decimal", unit="INR/quintal", required=False, role="min_price"),
            dict(name="max", kind="decimal", unit="INR/quintal", required=False, role="max_price"),
            dict(name="modal", kind="decimal", unit="INR/quintal", required=False,
                 role="modal_price"),
            dict(name="arrivals", kind="decimal", unit="tonne", required=False,
                 role="arrival_quantity"),
        ),
        natural_key=("state", "district", "market", "commodity", "date"),
    )  # fmt: skip
    data.update(overrides)
    return manifest(**data)


MANDI_COLUMNS = ("state", "district", "market", "commodity", "variety", "date", "min", "max",
                 "modal", "arrivals")  # fmt: skip


def market_aliases() -> AliasMap:
    entries = [
        ("state", "Andhra Pradesh", "IN-AP", None),
        ("district", "Guntur", "IN-AP-GNT", "IN-AP"),
        ("district", "Krishna", "IN-AP-KRI", "IN-AP"),
        ("market", "Tenali", "MKT-TENALI", "IN-AP-GNT"),
        # Same market name in two districts resolves per district, never globally.
        ("market", "Rythu Bazar", "MKT-RB-GNT", "IN-AP-GNT"),
        ("market", "Rythu Bazar", "MKT-RB-KRI", "IN-AP-KRI"),
        # One physical market re-filed under a new district: one market ID for both.
        ("market", "Ponnur", "MKT-PONNUR", "IN-AP-GNT"),
        ("market", "Ponnur", "MKT-PONNUR", "IN-AP-KRI"),
        ("crop", "Paddy(Dhan)(Common)", "paddy", None),
        ("crop", "Gram", "chickpea", None),
        ("crop", "Gram", "green_gram", None),
        ("variety", "Common", "paddy-common", "paddy"),
    ]
    return AliasMap(
        AliasEntry.model_validate(
            dict(kind=k, alias=a, canonical_id=c, scope=s, reviewed_by="fixture-review")
        )
        for k, a, c, s in entries
    )


CLOSURES = (
    MarketClosure(
        market_id="MKT-TENALI", local_date=date(2026, 12, 4), reason="Notified holiday",
        reviewed_by="fixture-review",
    ),
)  # fmt: skip


def mandi_row(**cells: str) -> dict[str, str | None]:
    base = dict(state="Andhra Pradesh", district="Guntur", market="Tenali",
                commodity="Paddy(Dhan)(Common)", variety="Common", date="05/12/2026",
                min="2200", max="2500", modal="2350", arrivals="12.5")  # fmt: skip
    base.update(cells)
    return {k: (v or None) for k, v in base.items()}
