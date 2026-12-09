"""Product label candidates: brand, product name, registration, net content, batch, dates.

Label text is evidence, never authority (MASTER_SPEC §8 F03, §10.3): the product name only proposes
catalog candidates, and a registration number that differs from the candidate's verified catalog
registration is a CONFLICT whose catalog value stands. The product name is the first line that
names a catalog product, else the tallest text line (LAYOUT_HEURISTIC).
"""

import re
from datetime import date, timedelta
from decimal import Decimal

from farmmargin.core.units import normalize_quantity
from farmmargin.domain.procurement.catalog import (
    CatalogProduct,
    IdentityObservation,
    ProductCatalog,
    normalize_registration,
)
from farmmargin.domain.procurement.ocr.document import LabelIdentity, ParsedDocument
from farmmargin.domain.procurement.ocr.layout import Candidate, Line, Piece, TokenLike, segments
from farmmargin.domain.procurement.ocr.lexicon import (
    UNIT_DIMENSION,
    parse_quantity,
    period_bounds,
    unit_word,
)
from farmmargin.domain.procurement.ocr.policy import LABEL_MAX_AGE_DAYS, LABEL_MAX_SHELF_DAYS
from farmmargin.domain.procurement.ocr.receipt import read_date

_END = r"(?![a-z])\.?"
_KEYS: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (k, re.compile(p))
    for k, p in (
        (
            "REG",
            rf"\b(?:reg(?:n|d|istration)?\.?\s*(?:no|number|#){_END}|registration{_END}"
            rf"|cir\s*(?:no|reg\w*){_END})",
        ),
        ("BATCH", rf"\b(?:batch|lot)\s*(?:no|number|#)?{_END}|\bb\.\s*no{_END}"),
        (
            "MFG",
            rf"\b(?:date\s+of\s+(?:mfg|manufacture)|mfg\.?\s*(?:date|dt)?|mfd\.?(?:\s*on)?"
            rf"|manufactured\s+on|d\.o\.m){_END}",
        ),
        (
            "EXP",
            rf"\b(?:date\s+of\s+expiry|expiry\s*(?:date)?|exp\.?\s*(?:date|dt)?|use\s+before"
            rf"|best\s+before){_END}",
        ),
        ("NET", rf"\bnet\s*(?:contents?|qty|quantity|wt|weight|vol|volume){_END}"),
        ("BRAND", rf"\bbrand(?:\s*name)?{_END}"),
    )
)
_LETTER = re.compile(r"[^\W\d_]")


def _text(key: str, pieces: tuple[Piece, ...], limit: int) -> Candidate | None:
    words = tuple(p for p in pieces if p.text.strip(":-#."))
    if not words:
        return None
    return Candidate(key, " ".join(p.text for p in words).strip(":-#. ")[:limit], (), [], words)


def _net(pieces: tuple[Piece, ...]) -> tuple[Candidate, Candidate] | None:
    for n, p in enumerate(pieces):
        reading, unit, _ = parse_quantity(p.text)
        if reading.reasons == ("UNREADABLE_NUMBER",):
            continue
        unit_piece: Piece | None = p if unit else None
        if unit is None and n + 1 < len(pieces) and (unit := unit_word(pieces[n + 1].text)):
            unit_piece = pieces[n + 1]
        qty = Candidate.read("net_quantity", reading, (p,))
        if unit is None or unit_piece is None:
            return qty, Candidate("net_unit")
        return qty, Candidate("net_unit", unit, (), [], (unit_piece,))
    return None


def _identify(
    catalog: ProductCatalog, *, name_text: str | None = None, registration_no: str | None = None
) -> tuple[str, ...]:
    obs = IdentityObservation(source="OCR", name_text=name_text, registration_no=registration_no)
    match = catalog.identify(obs)
    return () if match.status in ("CONFLICT", "NOT_FOUND") else match.candidates


def parse_label(
    lines: list[Line], tokens: tuple[TokenLike, ...], *, upload_day: date, catalog: ProductCatalog
) -> ParsedDocument:
    earliest = upload_day - timedelta(days=LABEL_MAX_AGE_DAYS)
    found: dict[str, Candidate] = {}
    keyword_lines: set[int] = set()
    for i, line in enumerate(lines):
        _, segs = segments(line, _KEYS)
        if segs:
            keyword_lines.add(i)
        for kind, values in segs:
            got: Candidate | None = None
            if kind == "REG":
                got = _text("registration_no", values, 128)
            elif kind == "BATCH":
                got = _text("batch", values[:1], 64)
            elif kind == "BRAND":
                got = _text("brand", values, 128)
            elif kind in ("MFG", "EXP"):
                key = "manufactured_on" if kind == "MFG" else "expires_on"
                latest = upload_day + timedelta(days=LABEL_MAX_SHELF_DAYS if kind == "EXP" else 0)
                read = read_date(values, earliest, latest, months=True)
                got = Candidate.read(key, *read) if read else None
            elif kind == "NET" and (net := _net(values)) is not None:
                found.setdefault("net_quantity", net[0])
                got = net[1]
            if got is not None and got.key not in found:
                found[got.key] = got

    name, name_ids = Candidate("product_name"), tuple[str, ...]()
    plain = [
        line for i, line in enumerate(lines) if i not in keyword_lines and _LETTER.search(line.text)
    ]
    for line in plain:
        if ids := _identify(catalog, name_text=line.text):
            name, name_ids = Candidate("product_name", line.text[:512], (), [], line.pieces), ids
            break
    else:
        if plain:
            tallest = max(plain, key=lambda ln: (ln.height, -lines.index(ln)))
            name = Candidate("product_name", tallest.text[:512], (), [], tallest.pieces)
            name.add("LAYOUT_HEURISTIC")

    reg = found.get("registration_no", Candidate("registration_no"))
    net_q = found.get("net_quantity", Candidate("net_quantity"))
    net_u = found.get("net_unit", Candidate("net_unit"))
    mfg = found.get("manufactured_on", Candidate("manufactured_on"))
    exp = found.get("expires_on", Candidate("expires_on"))
    identity = _check_identity(catalog, name, name_ids, reg, net_q, net_u)
    flags: list[str] = [] if lines else ["NO_TEXT_READ"]
    if (
        isinstance(mfg.value, str)
        and isinstance(exp.value, str)
        and period_bounds(exp.value)[1] < period_bounds(mfg.value)[0]
    ):
        mfg.add("EXPIRY_BEFORE_MANUFACTURE")
        exp.add("EXPIRY_BEFORE_MANUFACTURE")
    if isinstance(exp.value, str) and period_bounds(exp.value)[1] < upload_day:
        flags.append("EXPIRED_AT_UPLOAD")
    cands = [
        found.get("brand", Candidate("brand")),
        name,
        reg,
        net_q,
        net_u,
        found.get("batch", Candidate("batch")),
        mfg,
        exp,
    ]
    return ParsedDocument.model_validate(
        dict(
            document_type="PRODUCT_LABEL",
            fields=tuple(c.build(tokens) for c in cands),
            identity=identity,
            flags=tuple(flags),
        )
    )


def _check_identity(
    catalog: ProductCatalog,
    name: Candidate,
    name_ids: tuple[str, ...],
    reg: Candidate,
    net_q: Candidate,
    net_u: Candidate,
) -> LabelIdentity:
    reg_ids = _identify(catalog, registration_no=reg.value) if isinstance(reg.value, str) else ()
    if isinstance(reg.value, str) and not reg_ids:
        reg.add("REGISTRATION_NOT_IN_CATALOG")
    if name_ids and reg_ids and set(name_ids) != set(reg_ids):
        name.add("IDENTIFIERS_POINT_TO_DIFFERENT_PRODUCTS")
        reg.add("IDENTIFIERS_POINT_TO_DIFFERENT_PRODUCTS")
    candidates = name_ids or reg_ids
    product = catalog.get(candidates[0]) if len(candidates) == 1 else None
    if product is None:
        split = bool(name_ids and reg_ids and set(name_ids) != set(reg_ids))
        return LabelIdentity(
            status="CONFLICT" if split else "CANDIDATE" if candidates else "NOT_FOUND",
            candidates=tuple(sorted(set(name_ids) | set(reg_ids))),
        )
    verified = product.registration_no
    reg.catalog_value = verified
    conflict = bool(reg.reasons and "IDENTIFIERS_POINT_TO_DIFFERENT_PRODUCTS" in reg.reasons)
    if (
        isinstance(reg.value, str)
        and verified is not None
        and normalize_registration(reg.value) != normalize_registration(verified)
    ):
        reg.add("REGISTRATION_CONTRADICTS_CATALOG")
        conflict = True
    _check_net(product, net_q, net_u)
    return LabelIdentity(
        status="CONFLICT" if conflict else "CANDIDATE",
        candidates=tuple(sorted(set(name_ids) | set(reg_ids))),
        catalog_registration_no=verified,
    )


def _check_net(product: CatalogProduct, net_q: Candidate, net_u: Candidate) -> None:
    """The printed net content must be one of the catalog's verified packs (500 g read as 500 kg
    is not); a unit of another dimension is a conflict."""
    unit, qty = net_u.value, net_q.value
    if not isinstance(unit, str):
        return
    dim = UNIT_DIMENSION[unit]
    dims = {p.dimension for p in product.pack_sizes}
    if dim is not None and dim not in dims:
        net_u.add("UNIT_DIMENSION_MISMATCH")
        return
    if dim is None or not isinstance(qty, str) or Decimal(qty) <= 0:
        return
    value = normalize_quantity(Decimal(qty), unit).value
    if value not in {p.value for p in product.pack_sizes if p.dimension == dim}:
        net_q.add("NET_CONTENT_NOT_A_CATALOG_PACK")
        net_u.add("NET_CONTENT_NOT_A_CATALOG_PACK")
