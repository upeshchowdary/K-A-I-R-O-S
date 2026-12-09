"""F03-T02 OCR drafts: deterministic parsing, field status, catalog checks, confirmation (synthetic).

Every receipt, label, shop and product below is SYNTHETIC test data.
"""

import asyncio
import random
import threading
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from uuid import uuid4

import pytest
from fastapi import FastAPI, Request
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from farmmargin.api.v1 import ocr_drafts
from farmmargin.application.media import MediaRecord
from farmmargin.application.ocr_drafts import (
    OcrMismatch,
    build_draft,
    invoice_key,
    read_invoice_key,
    result_sha256,
)
from farmmargin.core.errors import AppError
from farmmargin.core.units import normalize_quantity
from farmmargin.domain.procurement.catalog import (
    ActiveIngredient,
    CatalogProduct,
    ProductCatalog,
)
from farmmargin.domain.procurement.ocr import (
    ChangeRequest,
    ConfirmationRejected,
    FieldChange,
    ParsedDocument,
    changes,
    parse_document,
    resolve,
)
from farmmargin.domain.procurement.ocr.lexicon import parse_date, parse_money, parse_quantity
from farmmargin.domain.procurement.ocr.policy import CONFIDENCE_THRESHOLD
from farmmargin.intelligence.multimodal import ImageFacts, QualityCheck, QualityMetrics
from farmmargin.intelligence.multimodal.ocr_types import OcrResult, OcrToken

pytestmark = pytest.mark.unit
UPLOAD = date(2026, 4, 20)
NOW = datetime(2026, 4, 20, 6, 0, tzinfo=UTC)
Row = list[tuple[str, int]]


async def test_timed_out_read_holds_its_slot_until_worker_finishes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    release = threading.Event()
    app = FastAPI()
    slots = app.state.ocr_slots = asyncio.Semaphore(1)
    request = Request({"type": "http", "app": app})

    class SlowEngine:
        def read(self, image: bytes, *, languages: tuple[str, ...]) -> OcrResult:
            release.wait(5)
            raise RuntimeError("synthetic worker stopped")

    monkeypatch.setattr(ocr_drafts, "OCR_SECONDS", 0.02)
    monkeypatch.setattr(ocr_drafts, "SLOT_WAIT_SECONDS", 0.02)
    try:
        with pytest.raises(AppError) as first:
            await ocr_drafts._read(request, SlowEngine(), b"test", "te")
        assert first.value.code == "OCR_FAILED" and slots.locked()
        with pytest.raises(AppError) as second:
            await ocr_drafts._read(request, SlowEngine(), b"test", "hi")
        assert second.value.code == "OCR_BUSY"
    finally:
        release.set()
    await asyncio.wait_for(slots.acquire(), timeout=5)


def te(ascii_digits: str) -> str:
    """The same number written in Telugu digits."""
    return ascii_digits.translate({ord(c): chr(0x0C66 + int(c)) for c in "0123456789"})


def hi(ascii_digits: str) -> str:
    """The same number written in Devanagari digits."""
    return ascii_digits.translate({ord(c): chr(0x0966 + int(c)) for c in "0123456789"})


def tok(text: str, x: int, y: int, conf: str | None = "0.98", page: int = 1) -> OcrToken:
    w = 12 * len(text)
    return OcrToken(
        page=page,
        text=text,
        polygon=((x, y), (x + w, y), (x + w, y + 20), (x, y + 20)),
        confidence=None if conf is None else Decimal(conf),
    )


def tokens(rows: list[Row], conf: str | None = "0.98") -> tuple[OcrToken, ...]:
    return tuple(tok(t, x, 40 * i, conf) for i, row in enumerate(rows) for t, x in row)


def product(
    pid: str = "syn-wp-1", reg: str = "CIR-SYN-0001", name: str = "Synthocide 5 WP"
) -> CatalogProduct:
    return CatalogProduct(
        product_id=pid,
        brand="SynBrand",
        name=name,
        category="PESTICIDE",
        formulation="WP",
        active_ingredients=(
            ActiveIngredient(name="synthetrin", concentration=Decimal("5"), unit="PCT_W_W"),
        ),
        registration_no=reg,
        pack_sizes=tuple(
            normalize_quantity(Decimal(v), u) for v, u in (("250", "g"), ("500", "g"), ("1", "kg"))
        ),
        status="APPROVED",
        reviewed_by="reviewer-1",
        reviewed_at=NOW - timedelta(days=30),
    )


CATALOG = ProductCatalog([product(), product("syn-wp-2", "CIR-SYN-0002", "Othercide 10 WP")])
EMPTY = ProductCatalog([])


def receipt(*items: Row, extra: list[Row] | None = None, total: str | None = "883.00") -> list[Row]:
    rows: list[Row] = [
        [("Sri Synthetic Agro Traders", 10)],
        [("Bill No: 1234", 10), ("Date: 13/04/26", 400)],
        [("Item", 10), ("Qty", 300), ("Rate", 420), ("Amount", 560)],
    ]
    rows += list(items) or [
        [("Urea 45kg", 10), ("2", 300), ("266.50", 420), ("533.00", 560)],
        [("Neem oil", 10), ("1 L", 300), ("₹350", 420), ("350.00", 560)],
    ]
    rows += extra or []
    if total is not None:
        rows.append([("Total", 10), (total, 560)])
    return rows


def parse(
    rows: list[Row], kind: Any = "RECEIPT", catalog: ProductCatalog = EMPTY, **kw: Any
) -> ParsedDocument:
    return parse_document(kind, tokens(rows, **kw), upload_day=UPLOAD, catalog=catalog)


def f(doc: ParsedDocument, key: str) -> Any:
    got = doc.field(key)
    assert got is not None, key
    return got


# ---- locale-aware reading ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "paise"),
    [
        ("1,00,000", 10_000_000),  # lakh grouping
        ("100,000", 10_000_000),
        ("Rs. 350", 35_000),
        ("₹3,500.50", 350_050),
        ("INR 12.5", 1_250),
        ("350/-", 35_000),
        (te("350"), 35_000),  # Telugu digits
        (hi("350.00"), 35_000),  # Devanagari digits
    ],
)
def test_money_readings(text: str, paise: int) -> None:
    assert parse_money(text).value == paise


def test_money_ambiguity_and_refusals() -> None:
    amb = parse_money("1.000")
    assert amb.value is None and amb.alternatives == (100, 100_000)
    assert amb.reasons == ("AMBIGUOUS_DECIMAL_SEPARATOR",)
    assert parse_money("35,00").reasons == ("INVALID_DIGIT_GROUPING",)
    assert parse_money("-50.00").value is None
    assert parse_money("-50.00", signed=True).value == -5_000
    assert parse_money("abc").reasons == ("UNREADABLE_NUMBER",)
    assert parse_money("5,00,00,000.00").reasons == ("AMOUNT_OUT_OF_RANGE",)


def test_quantity_and_units() -> None:
    assert parse_quantity("500g")[:2] == (parse_quantity("500")[0], "g")
    assert parse_quantity("2 qtl")[1] == "quintal" and parse_quantity("1.5 ltr")[1] == "L"
    assert parse_quantity("3 bags")[1] == "bag"  # a bag carries no mass unless stated
    assert parse_quantity("0")[0].reasons == ("NON_POSITIVE_QUANTITY",)
    assert parse_quantity("-2")[0].value is None
    assert parse_quantity("1,5")[0].alternatives == ("1.5", "15")
    assert parse_quantity("5 widgets")[0].reasons == ("UNREADABLE_NUMBER",)


def test_dates_are_never_silently_chosen() -> None:
    early, late = UPLOAD - timedelta(days=730), UPLOAD
    assert parse_date("13/04/26", earliest=early, latest=late).value == "2026-04-13"
    both = parse_date("03/04/26", earliest=early, latest=date(2026, 5, 1))
    assert both.value is None and both.reasons == ("AMBIGUOUS_DAY_MONTH",)
    assert both.alternatives == ("2026-03-04", "2026-04-03")
    one = parse_date("03/04/26", earliest=early, latest=date(2026, 3, 10))
    assert one.value == "2026-03-04" and one.reasons == ("DAY_MONTH_ORDER_INFERRED",)
    assert parse_date("03/03/2026", earliest=early, latest=late).reasons == ()
    assert parse_date("03-Apr-2026", earliest=early, latest=late).value == "2026-04-03"
    assert parse_date("25/12/26", earliest=early, latest=late).reasons == ("DATE_IN_FUTURE",)
    assert parse_date("2020-01-01", earliest=early, latest=late).reasons == (
        "DATE_BEFORE_LOWER_BOUND",
    )
    assert parse_date("31/02/26", earliest=early, latest=late).reasons == ("INVALID_DATE",)
    assert parse_date("03/2026", earliest=early, latest=late, months=True).value == "2026-03"


# ---- receipts -----------------------------------------------------------------------------------


def test_clean_receipt_reads_confident_but_still_needs_every_critical_confirmation() -> None:
    doc = parse(receipt())
    assert f(doc, "invoice_number").value == "1234"
    assert f(doc, "invoice_date").value == "2026-04-13"
    assert f(doc, "total").value == 88_300 and f(doc, "total").status == "CONFIDENT"
    assert f(doc, "supplier_name").reasons == ("LAYOUT_HEURISTIC",)
    assert [c.arithmetic for c in doc.line_checks] == ["MATCH", "MATCH"]
    assert doc.total_check is not None and doc.total_check.status == "MATCH"
    assert f(doc, "line.1.quantity").value == "2" and f(doc, "line.1.unit").status == "MISSING"
    assert (f(doc, "line.2.unit").value, f(doc, "line.2.unit_price").value) == ("L", 35_000)
    resolved = resolve(doc, [])
    assert not resolved.complete and "total" in resolved.pending
    assert set(resolved.pending) == {x.key for x in doc.fields if x.critical}
    assert f(doc, "line.1.amount").tokens[0].polygon and f(doc, "total").raw_text == "883.00"


def test_350_read_as_3500_breaks_line_and_total_checks() -> None:
    doc = parse(receipt(
        [("Urea 45kg", 10), ("2", 300), ("266.50", 420), ("533.00", 560)],
        [("Neem oil", 10), ("1 L", 300), ("₹350", 420), ("3,500.00", 560)],
    ))  # fmt: skip
    for key in ("line.2.quantity", "line.2.unit_price", "line.2.amount"):
        assert f(doc, key).status == "UNCERTAIN"
        assert {"LINE_ARITHMETIC_MISMATCH", "POSSIBLE_DIGIT_SHIFT"} <= set(f(doc, key).reasons)
    assert "TOTAL_MISMATCH" in f(doc, "total").reasons
    assert f(doc, "line.1.quantity").status == "CONFIDENT"  # the consistent line stays sure


def test_500_g_read_as_500_kg_is_outside_the_catalog_range() -> None:
    def line(qty: str) -> ParsedDocument:
        row = [("Synthocide 5 WP", 10), (qty, 300), ("0.70", 420), ("350.00", 560)]
        return parse(receipt(row, total="350.00"), catalog=CATALOG)

    wrong = line("500 kg")
    assert wrong.line_checks[0].arithmetic == "MATCH"  # arithmetic alone cannot catch it
    assert wrong.line_checks[0].catalog_candidates == ("syn-wp-1",)
    assert "QUANTITY_OUTSIDE_CATALOG_RANGE" in f(wrong, "line.1.quantity").reasons
    assert f(wrong, "line.1.quantity").status == "UNCERTAIN"
    right = line("500 g")
    assert "QUANTITY_OUTSIDE_CATALOG_RANGE" not in f(right, "line.1.quantity").reasons
    assert f(right, "line.1.quantity").status == "CONFIDENT"
    litres = line("2 L")
    assert f(litres, "line.1.unit").status == "CONFLICT"
    assert "UNIT_DIMENSION_MISMATCH" in f(litres, "line.1.unit").reasons


def test_total_tolerance_and_round_off() -> None:
    assert parse(receipt(total="883.40")).total_check.status == "MATCH"  # type: ignore[union-attr]
    off = parse(receipt(total="884.00"))
    assert off.total_check is not None and off.total_check.status == "MISMATCH"
    assert off.total_check.difference_paise == 100
    exact = parse(receipt(extra=[[("Round Off", 10), ("0.40", 560)]], total="883.40"))
    assert exact.total_check is not None and exact.total_check.tolerance_paise == 0
    assert exact.total_check.status == "MATCH" and f(exact, "round_off").value == 40
    taxed = parse(
        receipt(
            extra=[[("CGST 9%", 10), ("10.00", 560)], [("Discount", 10), ("-3.00", 560)]],
            total="890.00",
        )
    )
    assert (f(taxed, "tax").value, f(taxed, "discount").value) == (1_000, 300)
    assert taxed.total_check is not None and taxed.total_check.status == "MATCH"


def test_non_positive_quantity_and_unknown_confidence() -> None:
    zero = parse(
        receipt([("Urea 45kg", 10), ("0", 300), ("266.50", 420), ("0.00", 560)], total="0.00")
    )
    assert f(zero, "line.1.quantity").reasons == ("NON_POSITIVE_QUANTITY",)
    neg = parse(receipt([("Urea 45kg", 10), ("-2", 300), ("266.50", 420), ("533.00", 560)]))
    assert (
        f(neg, "line.1.quantity").value is None and f(neg, "line.1.quantity").status == "UNCERTAIN"
    )
    low = parse(receipt(), conf="0.50")
    assert all(x.status != "CONFIDENT" for x in low.fields)
    assert "OCR_CONFIDENCE_LOW" in f(low, "total").reasons
    unknown = parse(receipt(), conf=None)
    assert f(unknown, "total").reasons == ("OCR_CONFIDENCE_UNKNOWN",)
    assert f(unknown, "total").confidence is None


def test_missing_is_never_zero() -> None:
    doc = parse(receipt(total=None))
    assert f(doc, "total").status == "MISSING" and f(doc, "total").value is None
    assert doc.field("tax") is None and doc.field("discount") is None  # absent, not zero
    assert doc.total_check is not None and doc.total_check.computed_paise is None
    free = parse(receipt(extra=[[("Discount", 10), ("0.00", 560)]]))
    assert f(free, "discount").value == 0  # a printed zero is a zero


def test_ambiguous_total_and_indic_digits() -> None:
    amb = parse(receipt(total="1.000"))
    assert f(amb, "total").value is None and f(amb, "total").alternatives == (100, 100_000)
    telugu = parse(
        receipt(
            [("Urea", 10), (te("2"), 300), (te("266.50"), 420), (te("533.00"), 560)],
            total=te("533.00"),
        )
    )
    assert f(telugu, "line.1.amount").value == 53_300
    assert telugu.line_checks[0].arithmetic == "MATCH"


def test_two_different_totals_conflict() -> None:
    doc = parse(receipt(extra=[[("Grand Total", 10), ("900.00", 560)]]))
    assert f(doc, "total").status == "CONFLICT" and f(doc, "total").alternatives == (88_300, 90_000)


def test_parsing_is_deterministic_and_token_order_free() -> None:
    rows = receipt()
    a = parse(rows)
    assert a == parse(rows)
    shuffled = list(tokens(rows))
    random.Random(7).shuffle(shuffled)
    b = parse_document("RECEIPT", tuple(shuffled), upload_day=UPLOAD, catalog=EMPTY)

    def view(d: ParsedDocument) -> list[tuple[Any, ...]]:
        return [(x.key, x.status, x.value, x.reasons, x.raw_text) for x in d.fields]

    assert view(a) == view(b) and a.total_check == b.total_check


# ---- labels -------------------------------------------------------------------------------------


def label(
    reg: str = "CIR-SYN-0001", net: str = "500 g", name: str = "Synthocide 5 WP"
) -> list[Row]:
    return [
        [("Brand: SynBrand", 10)],
        [(name, 10)],
        [(f"Reg. No: {reg}", 10)],
        [(f"Net Content: {net}", 10)],
        [("Batch No: B-77", 10)],
        [("Mfg: 03/2026", 10), ("Exp: 02/2028", 300)],
    ]


def test_label_reads_and_matches_catalog_candidate() -> None:
    doc = parse(label(), "PRODUCT_LABEL", CATALOG)
    assert doc.identity is not None and doc.identity.status == "CANDIDATE"
    assert doc.identity.candidates == ("syn-wp-1",)
    assert f(doc, "registration_no").status == "CONFIDENT"
    assert (f(doc, "net_quantity").value, f(doc, "net_unit").value) == ("500", "g")
    assert (f(doc, "manufactured_on").value, f(doc, "expires_on").value) == ("2026-03", "2028-02")
    assert f(doc, "batch").value == "B-77" and not f(doc, "batch").critical


def test_fake_label_registration_cannot_override_the_catalog() -> None:
    doc = parse(label(reg="CIR-FAKE-9999"), "PRODUCT_LABEL", CATALOG)
    reg = f(doc, "registration_no")
    assert reg.status == "CONFLICT" and "REGISTRATION_CONTRADICTS_CATALOG" in reg.reasons
    assert reg.catalog_value == "CIR-SYN-0001" and reg.value == "CIR-FAKE-9999"
    assert doc.identity is not None and doc.identity.status == "CONFLICT"
    assert doc.identity.catalog_registration_no == "CIR-SYN-0001"
    # The farmer can confirm what the label says; the catalog value still stands.
    done = changes(
        doc, [], [ChangeRequest(key="registration_no", action="CONFIRM")], upload_day=UPLOAD
    )
    assert resolve(doc, list(done)).registration_agrees is False
    other = parse(label(reg="CIR-SYN-0002"), "PRODUCT_LABEL", CATALOG)
    assert "IDENTIFIERS_POINT_TO_DIFFERENT_PRODUCTS" in f(other, "product_name").reasons
    assert other.identity is not None and other.identity.status == "CONFLICT"


def test_label_net_content_and_dates_checked() -> None:
    kg = parse(label(net="500 kg"), "PRODUCT_LABEL", CATALOG)
    assert "NET_CONTENT_NOT_A_CATALOG_PACK" in f(kg, "net_quantity").reasons
    ml = parse(label(net="500 ml"), "PRODUCT_LABEL", CATALOG)
    assert f(ml, "net_unit").status == "CONFLICT"
    rows = label()
    rows[-1] = [("Mfg: 03/2026", 10), ("Exp: 02/2025", 300)]
    backwards = parse(rows, "PRODUCT_LABEL", CATALOG)
    assert f(backwards, "expires_on").status == "CONFLICT"
    assert "EXPIRED_AT_UPLOAD" in backwards.flags
    rows[-1] = [("Mfg: 09/2026", 10)]
    assert "DATE_IN_FUTURE" in f(parse(rows, "PRODUCT_LABEL", CATALOG), "manufactured_on").reasons


def test_unknown_label_product_is_layout_heuristic_not_identity() -> None:
    doc = parse(label(name="Mystery Powder"), "PRODUCT_LABEL", CATALOG)
    assert "LAYOUT_HEURISTIC" in f(doc, "product_name").reasons
    assert "REGISTRATION_NOT_IN_CATALOG" not in f(doc, "registration_no").reasons
    assert doc.identity is not None and doc.identity.status == "CANDIDATE"  # via registration only


# ---- confirmation -------------------------------------------------------------------------------


def _all(doc: ParsedDocument, **override: ChangeRequest) -> list[ChangeRequest]:
    out = []
    for x in doc.fields:
        if x.key in override:
            out.append(override[x.key])
        elif x.critical:
            action = "CONFIRM" if x.value is not None else "ABSENT" if x.absent_allowed else None
            assert action is not None, x.key
            out.append(ChangeRequest(key=x.key, action=action))  # type: ignore[arg-type]
    return out


def test_confirmed_only_after_every_critical_field() -> None:
    doc = parse(receipt())
    first = changes(doc, [], [ChangeRequest(key="total", action="CONFIRM")], upload_day=UPLOAD)
    assert not resolve(doc, list(first)).complete
    rest = _all(
        doc,
        **{
            "line.1.unit": ChangeRequest(key="line.1.unit", action="CORRECT", value="bag"),
            "total": ChangeRequest(key="total", action="CORRECT", value=88_300),
        },
    )
    second = changes(doc, list(first), rest, upload_day=UPLOAD)
    unit = next(c for c in second if c.key == "line.1.unit")
    assert (unit.before, unit.after, unit.action) == (None, "bag", "CORRECT")
    resolved = resolve(doc, [*first, *second])
    assert resolved.complete and resolved.pending == () and resolved.arithmetic == "CONSISTENT"
    assert resolved.invoice_identity == ("sri synthetic agro traders", "1234")
    absent_price = changes(
        doc, second, [ChangeRequest(key="line.1.unit_price", action="ABSENT")], upload_day=UPLOAD
    )
    assert resolve(doc, [*second, *absent_price]).arithmetic == "INCOMPLETE"


def test_confirmation_refusals() -> None:
    doc = parse(
        receipt([("Urea 45kg", 10), ("0", 300), ("266.50", 420), ("0.00", 560)], total="0.00")
    )

    def refused(*reqs: ChangeRequest) -> str:
        with pytest.raises(ConfirmationRejected) as exc:
            changes(doc, [], list(reqs), upload_day=UPLOAD)
        return exc.value.code

    assert refused(ChangeRequest(key="line.1.quantity", action="CONFIRM")) == "NOTHING_TO_CONFIRM"
    assert (
        refused(ChangeRequest(key="line.1.quantity", action="CORRECT", value="0"))
        == "INVALID_VALUE"
    )
    assert refused(ChangeRequest(key="total", action="ABSENT")) == "ABSENT_NOT_ALLOWED"
    assert refused(ChangeRequest(key="line.9.amount", action="CONFIRM")) == "UNKNOWN_FIELD"
    assert (
        refused(
            ChangeRequest(key="total", action="CONFIRM"),
            ChangeRequest(key="total", action="CONFIRM"),
        )
        == "DUPLICATE_FIELD"
    )
    assert (
        refused(ChangeRequest(key="invoice_date", action="CORRECT", value="2026-05-01"))
        == "INVALID_VALUE"
    )
    assert refused(ChangeRequest(key="total", action="CORRECT", value="10")) == "INVALID_VALUE"
    assert refused(ChangeRequest(key="total", action="CONFIRM", value=1)) == "VALUE_NOT_EXPECTED"
    assert (
        refused(ChangeRequest(key="invoice_number", action="ABSENT", value="1234"))
        == "VALUE_NOT_EXPECTED"
    )
    ok = changes(doc, [], [ChangeRequest(key="invoice_number", action="ABSENT")], upload_day=UPLOAD)
    assert ok[0].after is None and ok[0].before == "1234"
    with pytest.raises(ValueError):
        FieldChange(key="total", action="CONFIRM", before=1, after=2)


def test_corrections_are_judged_on_confirmed_values() -> None:
    doc = parse(receipt())
    bad = _all(
        doc,
        total=ChangeRequest(key="total", action="CORRECT", value=90_000),
        **{"line.1.unit": ChangeRequest(key="line.1.unit", action="CORRECT", value="bag")},
    )
    resolved = resolve(doc, list(changes(doc, [], bad, upload_day=UPLOAD)))
    assert resolved.complete and resolved.arithmetic == "INCONSISTENT"


def test_label_completion_ignores_non_critical_fields() -> None:
    doc = parse(label(), "PRODUCT_LABEL", CATALOG)
    done = changes(doc, [], _all(doc), upload_day=UPLOAD)
    resolved = resolve(doc, list(done))
    assert resolved.complete and resolved.registration_agrees is True
    assert {s.key for s in resolved.fields if s.resolution == "PENDING"} == {"brand", "batch"}


# ---- application ------------------------------------------------------------------------------


def _media(stored: str, kind: Any = "RECEIPT", at: datetime = NOW) -> MediaRecord:
    facts = ImageFacts(
        source_format="JPEG",
        original_sha256="a" * 64,
        original_bytes=10,
        source_width=1600,
        source_height=1200,
        orientation=1,
        color="ASSUMED_SRGB",
        metadata_removed=(),
        stored_format="JPEG",
        stored_sha256=stored,
        stored_bytes=10,
        width=1600,
        height=1200,
        encoder="synthetic",
    )
    metrics = QualityMetrics(
        analysis_width=800,
        analysis_height=600,
        laplacian_variance=Decimal("500"),
        mean_luma=Decimal("120"),
        dark_fraction=Decimal("0"),
        bright_fraction=Decimal("0"),
    )
    return MediaRecord(
        media_id=uuid4(),
        farm_id=uuid4(),
        season_id=uuid4(),
        kind=kind,
        created_at=at,
        image=facts,
        quality=QualityCheck(verdict="ACCEPTED", reasons=(), metrics=metrics),
        policy_version="synthetic",
    )


def _result(stored: str, rows: list[Row]) -> OcrResult:
    return OcrResult(
        engine="synthetic-test-double",
        engine_version="0",
        model_ids=("none",),
        languages=("te", "hi", "en"),
        preprocessing_version="none",
        source_sha256=stored,
        pages=1,
        tokens=tokens(rows),
    )


def test_build_draft_binds_the_stored_image_and_ist_upload_day() -> None:
    media = _media("b" * 64, at=datetime(2026, 4, 19, 20, 0, tzinfo=UTC))  # 01:30 IST on 20 Apr
    result = _result("b" * 64, receipt())
    draft = build_draft(
        draft_id=uuid4(),
        media=media,
        result=result,
        catalog=EMPTY,
        catalog_sha256="c" * 64,
        now=NOW,
    )
    assert draft.upload_day == date(2026, 4, 20) and draft.verified is False
    assert draft.provenance.ocr_result_sha256 == result_sha256(result)
    assert draft.provenance.token_count == len(result.tokens)
    assert read_invoice_key(draft.document) == invoice_key("Sri Synthetic Agro Traders", "1234")
    assert invoice_key("SRI SYNTHETIC AGRO TRADERS.", "12-34") == invoice_key(
        "sri synthetic agro traders", "1234"
    )
    with pytest.raises(OcrMismatch):
        build_draft(
            draft_id=uuid4(),
            media=media,
            result=_result("d" * 64, receipt()),
            catalog=EMPTY,
            catalog_sha256="c" * 64,
            now=NOW,
        )
    with pytest.raises(ValueError):
        build_draft(
            draft_id=uuid4(),
            media=_media("b" * 64, "CROP_PHOTO"),
            result=result,
            catalog=EMPTY,
            catalog_sha256="c" * 64,
            now=NOW,
        )


# ---- property ---------------------------------------------------------------------------------

_conf = st.one_of(st.none(), st.decimals(min_value=0, max_value=1, places=2))


@settings(max_examples=150, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(
    lines=st.lists(
        st.tuples(
            st.integers(1, 50),  # quantity
            st.integers(1, 500_000),  # unit price, paise
            st.sampled_from([0, 0, 1, -1, 100, 900]),  # amount perturbation, paise
            st.permutations([0, 1, 2, 3]),  # x-slot permutation within the line
            _conf,
        ),
        min_size=1,
        max_size=4,
    ),
    total_shift=st.sampled_from([0, 0, 40, 100, 5_000]),
)
def test_failed_arithmetic_or_weak_confidence_is_never_confident(
    lines: list[tuple[int, int, int, list[int], Decimal | None]], total_shift: int
) -> None:
    rows: list[Row] = []
    conf_rows: list[Decimal | None] = []
    total = 0
    for qty, price, shift, slots, conf in lines:
        amount = qty * price + shift
        total += amount
        texts = [
            "Item",
            str(qty),
            f"{price // 100}.{price % 100:02d}",
            f"{amount // 100}.{amount % 100:02d}",
        ]
        rows.append([(texts[i], 10 + 150 * slots[i]) for i in range(4)])
        conf_rows.append(conf)
    total += total_shift
    toks = list(tokens(receipt(*rows, total=f"{total // 100}.{total % 100:02d}")))
    first = 1 + 2 + 4  # tokens of the supplier, invoice and header rows
    for n, conf in enumerate(conf_rows):
        for k in range(4):
            i = first + 4 * n + k
            toks[i] = toks[i].model_copy(update={"confidence": conf})
    doc = parse_document("RECEIPT", tuple(toks), upload_day=UPLOAD, catalog=EMPTY)
    by_index = {i: t for i, t in enumerate(toks)}
    for fld in doc.fields:
        weak = [by_index[r.index].confidence for r in fld.tokens]
        if any(c is None or c < CONFIDENCE_THRESHOLD for c in weak):
            assert fld.status != "CONFIDENT", fld.key
    for check in doc.line_checks:
        n = check.line
        q, p, a = (f(doc, f"line.{n}.{k}") for k in ("quantity", "unit_price", "amount"))
        if q.value is not None and p.value is not None and a.value is not None:
            exact = (Decimal(q.value) * p.value).quantize(Decimal(1), rounding=ROUND_HALF_UP)
            if exact != a.value:
                assert "CONFIDENT" not in (q.status, p.status, a.status)
    tc = doc.total_check
    if tc is not None and tc.status == "MISMATCH":
        assert f(doc, "total").status != "CONFIDENT"
    assert resolve(doc, []).complete is False  # never auto-confirmed
