"""CD-P03-02 market normalization, closure, freshness and OGD adapter contracts (synthetic)."""

import hashlib
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from pydantic import SecretStr, ValidationError
from tests.source_fixtures import (
    CLOSURES,
    HOST,
    MANDI_COLUMNS,
    T0,
    mandi_row,
    market_aliases,
    market_manifest,
)

from farmmargin.core.units import normalize_quantity
from farmmargin.domain.sources.batch import (
    ParsedTable,
    PartitionKey,
    RawPayload,
    RowError,
    SourceFetchError,
    evaluate_batch,
)
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.market import (
    IST,
    MarketNormalizer,
    MarketSchema,
    market_freshness,
    parse_market_date,
)
from farmmargin.infrastructure.providers.ogd import OgdMarketAdapter, OgdRequestConfig

pytestmark = pytest.mark.unit
OGD_MANIFEST = Path(__file__).resolve().parents[2] / "data" / "manifests" / "ogd_market_prices.yaml"


def normalizer() -> MarketNormalizer:
    return MarketNormalizer(market_manifest(), market_aliases(), CLOSURES)


def values(**cells: str) -> dict[str, str | None]:
    return dict(normalizer()(mandi_row(**cells), 1).values)


def reject(**cells: str) -> str:
    with pytest.raises(RowError) as caught:
        normalizer()(mandi_row(**cells), 1)
    return caught.value.reason


def test_ogd_manifest_is_reviewed_but_blocked() -> None:
    m = load_manifest(OGD_MANIFEST)
    assert m.status == "BLOCKED_EXTERNAL" and not m.runnable(allow_synthetic=True)
    assert m.egress_hosts == ("api.data.gov.in",) and m.redistribution == "UNKNOWN"
    schema = MarketSchema(m)
    assert schema.date_format == "dd/mm/yyyy" and schema.stale_open_days == 2
    assert set(schema.factors.values()) == {Decimal(100)}
    assert "arrival_quantity" not in schema.columns  # no invented arrivals column
    # Schema verified and GODL accepted for the pilot; only reviewed aliases remain open.
    assert m.last_verified_at is not None and len(m.blockers) == 1
    assert m.license_ref.startswith("Government Open Data License - India; accepted")
    assert "Commodity_Code" in {f.name for f in m.fields if f.role is None}


def test_quintal_to_kg_is_exact_and_representation_stable() -> None:
    v = values(min="2200", max="2475.75", modal="2350.5")
    assert (v["min_inr_per_kg"], v["max_inr_per_kg"], v["modal_inr_per_kg"]) == (
        "22", "24.7575", "23.505",
    )  # fmt: skip
    assert v["source_price_unit"] == "INR/quintal" and v["price_status"] == "REPORTED"
    # Formatting-only differences in the source never become a revision.
    a, b = normalizer()(mandi_row(modal="2350"), 1), normalizer()(mandi_row(modal="2350.00"), 1)
    assert a.content_sha256 == b.content_sha256
    tiny = values(min="0.01", modal="0.01", max="0.01")
    assert tiny["modal_inr_per_kg"] == "0.0001"
    assert values(min="1E+3", modal="1000", max="1000")["min_inr_per_kg"] == "10"


@pytest.mark.parametrize(
    ("cells", "reason"),
    [
        (dict(modal="-1"), "INVALID_VALUE"),
        (dict(modal="0", min="", max=""), "INVALID_VALUE"),  # zero is not a mandi price
        (dict(min="2400"), "INVALID_VALUE"),  # min > modal
        (dict(max="2300"), "INVALID_VALUE"),  # modal > max
        (dict(min="2600", modal="", max="2500"), "MISSING_REQUIRED"),
        (dict(modal=""), "MISSING_REQUIRED"),
        (dict(modal="NaN"), None),
        (dict(modal="2,350"), None),
        (dict(arrivals="-1"), None),
        (dict(date="2026-12-05"), "INVALID_VALUE"),  # declared layout only
        (dict(date="31/02/2026"), "INVALID_VALUE"),
        (dict(commodity="Gram"), "AMBIGUOUS_ALIAS"),
        (dict(market="Unknown Yard"), "UNMAPPED_ALIAS"),
        (dict(variety="Sona Masuri"), "UNMAPPED_ALIAS"),
    ],
)
def test_invalid_rows_are_rejected(cells: dict[str, str], reason: str | None) -> None:
    if reason is None:  # plain ValueError: the batch gate classifies it as INVALID_VALUE
        with pytest.raises(ValueError):
            normalizer()(mandi_row(**cells), 1)
    else:
        assert reject(**cells) == reason


def test_missing_and_closure_stay_distinct() -> None:
    record = normalizer()(mandi_row(min="", max="", arrivals="", variety=""), 1)
    v, m = dict(record.values), dict(record.missing)
    assert v["modal_inr_per_kg"] == "23.5" and v["min_inr_per_kg"] is None
    assert m == {"min_inr_per_kg": "NOT_REPORTED", "max_inr_per_kg": "NOT_REPORTED",
                 "arrival_kg": "NOT_REPORTED", "variety_id": "NOT_REPORTED",
                 "grade_id": "NOT_REPORTED"}  # fmt: skip
    assert record.natural_key == ("MKT-TENALI", "paddy", "UNSPECIFIED", "UNSPECIFIED",
                                  "2026-12-05")  # fmt: skip
    closed = normalizer()(mandi_row(date="04/12/2026", min="", max="", modal="", arrivals=""), 1)
    cv, cm = dict(closed.values), dict(closed.missing)
    assert cv["price_status"] == "SOURCE_CLOSED" and cv["modal_inr_per_kg"] is None
    assert cm["modal_inr_per_kg"] == cm["arrival_kg"] == "SOURCE_CLOSED"
    # A price on a documented closure day contradicts the calendar: rejected, not guessed.
    assert reject(date="04/12/2026") == "INVALID_VALUE"
    assert reject(date="04/12/2026", min="", max="", modal="", arrivals="3") == "INVALID_VALUE"
    zero = normalizer()(mandi_row(date="04/12/2026", min="", max="", modal="", arrivals="0"), 1)
    assert dict(zero.values)["arrival_kg"] == "0" and "arrival_kg" not in dict(zero.missing)
    # A closure is per market: the same day elsewhere is an ordinary missing report.
    assert reject(market="Rythu Bazar", date="04/12/2026", modal="") == "MISSING_REQUIRED"


def test_arrivals_tonne_to_kg_and_reported_zero_kept() -> None:
    assert values(arrivals="12.5")["arrival_kg"] == "12500"
    assert values(arrivals="0")["arrival_kg"] == "0"
    assert values(arrivals="0.000")["arrival_kg"] == "0"
    assert normalize_quantity(Decimal("2"), "tonne").value == Decimal("2000")


def test_scoped_aliases_and_local_date() -> None:
    gnt = normalizer()(mandi_row(market="Rythu Bazar"), 1)
    kri = normalizer()(mandi_row(market="Rythu Bazar", district="Krishna"), 1)
    assert (gnt.natural_key[0], kri.natural_key[0]) == ("MKT-RB-GNT", "MKT-RB-KRI")
    assert reject(market="Tenali", district="Krishna") == "UNMAPPED_ALIAS"
    assert gnt.effective_at == datetime(2026, 12, 4, 18, 30, tzinfo=UTC)
    assert dict(gnt.values)["market_date"] == "2026-12-05"
    assert parse_market_date("2026-12-05", "iso") == date(2026, 12, 5)


def test_partition_binding_and_batch() -> None:
    bound = normalizer().bind(date(2026, 12, 5))
    rows = (
        mandi_row(),
        mandi_row(market="Rythu Bazar"),
        mandi_row(market="Rythu Bazar", date="04/12/2026"),  # other day
        mandi_row(modal="2400"),  # conflicts with row 1 → both rejected
    )
    table = ParsedTable(
        columns=MANDI_COLUMNS, rows=tuple(tuple(r[c] or "" for c in MANDI_COLUMNS) for r in rows)
    )
    plan = evaluate_batch(
        market_manifest(max_rejected_fraction="0.8"), table, bound,
        datetime(2026, 12, 5, 12, tzinfo=UTC),
    )  # fmt: skip
    assert plan.status == "PUBLISHABLE" and [r.natural_key[0] for r in plan.records] == [
        "MKT-RB-GNT"
    ]
    assert sorted((r.row_number, r.reason) for r in plan.rejections) == [
        (1, "CONFLICTING_DUPLICATE"), (3, "OUT_OF_PARTITION"), (4, "CONFLICTING_DUPLICATE"),
    ]  # fmt: skip
    early = evaluate_batch(market_manifest(), table, bound, T0.replace(day=4))
    assert {r.reason for r in early.rejections} >= {"FUTURE_EFFECTIVE"}


def test_market_freshness_counts_open_local_days() -> None:
    now = datetime(2026, 12, 6, 3, 30, tzinfo=UTC)  # 09:00 IST on 6 Dec
    assert market_freshness(None, now, (), 2) == "UNKNOWN"
    assert market_freshness(date(2026, 12, 4), now, (), 2) == "FRESH"
    assert market_freshness(date(2026, 12, 3), now, (), 2) == "STALE"
    assert market_freshness(date(2026, 12, 3), now, {date(2026, 12, 5)}, 2) == "FRESH"
    assert market_freshness(date(2025, 1, 1), now, {date(2026, 12, 5)}, 2) == "STALE"
    # 19:00 UTC on 5 Dec is already 6 Dec in India.
    late = datetime(2026, 12, 5, 19, tzinfo=UTC)
    assert late.astimezone(IST).date() == date(2026, 12, 6)
    assert market_freshness(date(2026, 12, 3), late, (), 2) == "STALE"
    with pytest.raises(ValueError):
        market_freshness(date(2026, 12, 3), datetime(2026, 12, 6), (), 2)


@pytest.mark.parametrize(
    "change",
    [
        lambda f: f[8].update(required=True),  # modal required makes closures unrepresentable
        lambda f: f[8].update(unit="INR/acre"),
        lambda f: f[9].update(unit="L"),
        lambda f: f[5].update(format=None),
        lambda f: f[2].update(role="mandi"),
        lambda f: f.pop(8),
        lambda f: f[4].update(kind="decimal"),
    ],
)
def test_market_schema_rejects_unsafe_layouts(change: Any) -> None:
    fields = [f.model_dump() for f in market_manifest().fields]
    change(fields)
    with pytest.raises((ValueError, ValidationError)):
        MarketSchema(market_manifest(fields=tuple(fields)))


def test_manifest_role_and_format_rules() -> None:
    fields = [f.model_dump() for f in market_manifest().fields]
    with pytest.raises(ValidationError, match="Duplicate field role"):
        market_manifest(fields=(*fields, dict(name="x", kind="text", required=False, role="state")))
    fields[0]["format"] = "iso"
    with pytest.raises(ValidationError, match="Only date fields"):
        market_manifest(fields=tuple(fields))
    with pytest.raises(ValueError, match="whole number"):
        MarketSchema(market_manifest(stale_after_seconds=90000))


def _adapter(**config: Any) -> OgdMarketAdapter:
    cfg = dict(base_url=f"https://{HOST}/resource",
               resource_id="00000000-0000-4000-8000-000000000000",
               date_filter_field="Arrival_Date", page_limit=3)  # fmt: skip
    cfg.update(config)
    return OgdMarketAdapter(
        market_manifest(), OgdRequestConfig.model_validate(cfg), SecretStr("FixtureKey0001"),
        market_aliases(), CLOSURES,
    )  # fmt: skip


def test_ogd_adapter_request_parse_and_guards() -> None:
    adapter = _adapter()
    key = PartitionKey(source_id="synthetic_mandi", partition="2026-12-05", requested_version="r1")
    url = adapter.request(key).url
    assert url.startswith(f"https://{HOST}/resource/00000000-0000-4000-8000-000000000000?")
    assert "filters%5BArrival_Date%5D=05%2F12%2F2026" in url and "format=csv" in url
    for bad in ("2026-12", "../x"):
        with pytest.raises(ValueError):
            adapter.request(key.model_copy(update={"partition": bad}))
    with pytest.raises(ValueError, match="another source"):
        adapter.request(key.model_copy(update={"source_id": "other_source"}))
    header = ",".join(MANDI_COLUMNS).encode() + b"\n"
    row = b"Andhra Pradesh,Guntur,Tenali,Paddy(Dhan)(Common),Common,05/12/2026,2200,2500,2350,1\n"

    def payload(body: bytes) -> RawPayload:
        return RawPayload.model_validate(dict(
            outcome="CONTENT", content=body, sha256=hashlib.sha256(body).hexdigest(),
            media_type="text/csv", fetched_at=T0))  # fmt: skip

    assert len(adapter.parse(payload(header + row * 2)).rows) == 2
    with pytest.raises(SourceFetchError, match="truncated"):
        adapter.parse(payload(header + row * 3))  # a full page may hide more rows
    record = adapter.normalizer(key)(mandi_row(), 1)
    assert record.natural_key[-1] == "2026-12-05"
    assert adapter.closed_days("MKT-TENALI") == {date(2026, 12, 4)}


@pytest.mark.parametrize(
    "bad",
    [dict(base_url="https://api.data.gov.in/resource"), dict(base_url="http://x.invalid/r"),
     dict(resource_id="not-a-uuid"), dict(page_limit=1), dict(date_filter_field="a&b")],
)  # fmt: skip
def test_ogd_adapter_rejects_unsafe_config(bad: dict[str, Any]) -> None:
    with pytest.raises((ValueError, ValidationError, SourceFetchError)):
        _adapter(**bad)


def test_ogd_key_shape_and_secrecy() -> None:
    with pytest.raises(ValueError) as caught:
        OgdMarketAdapter(
            market_manifest(),
            OgdRequestConfig(base_url=f"https://{HOST}/r",
                             resource_id="00000000-0000-4000-8000-000000000000",
                             date_filter_field="arrival_date", page_limit=10),
            SecretStr("bad&key=1"), market_aliases(), (),
        )  # fmt: skip
    assert "bad&key" not in str(caught.value)


def test_market_refiled_under_new_district_is_one_fact() -> None:
    def plan(*rows: dict[str, str | None]) -> Any:
        table = ParsedTable(
            columns=MANDI_COLUMNS,
            rows=tuple(tuple(r[c] or "" for c in MANDI_COLUMNS) for r in rows),
        )
        return evaluate_batch(market_manifest(), table, normalizer().bind(date(2026, 12, 5)), T0)

    same = plan(mandi_row(market="Ponnur"), mandi_row(market="Ponnur", district="Krishna"))
    assert (same.status, len(same.records), same.duplicates, same.rejections) == (
        "PUBLISHABLE", 1, 1, (),
    )  # fmt: skip
    assert "district_id" not in dict(same.records[0].values)
    # Both source-reported districts survive as lineage; lineage never changes the fact's hash.
    record = same.records[0]
    districts = {v for k, v in record.reported if k == "district"}
    assert (
        districts == {"Krishna", mandi_row()["district"]}
        and ("market", "Ponnur") in record.reported
    )
    assert record.content_sha256 == record.model_copy(update={"reported": ()}).content_sha256
    differ = plan(
        mandi_row(market="Ponnur"), mandi_row(market="Ponnur", district="Krishna", modal="2400"),
        mandi_row(),
    )  # fmt: skip
    assert [r.reason for r in differ.rejections] == ["CONFLICTING_DUPLICATE"] * 2
