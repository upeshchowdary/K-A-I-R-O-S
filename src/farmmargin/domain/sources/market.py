"""Daily mandi price normalization (MASTER_SPEC §6.1 market sources, CD-P03-02). Pure.

Values are mandi-reported min/max/modal prices for a market-day. They are not a farmer's actual
transaction price. Every source column gets its meaning only through a reviewed manifest role.
Names resolve only through reviewed aliases. A documented market closure is kept distinct from
a missing report.
"""

import re
from collections.abc import Collection, Iterable, Mapping
from datetime import UTC, date, datetime, time, timedelta, timezone
from decimal import Decimal, Inexact

from farmmargin.core.contracts import Freshness, NonEmpty
from farmmargin.core.numeric import WORK_CONTEXT, StrictModel, exact_decimal
from farmmargin.core.units import FACTORS, normalize_quantity
from farmmargin.domain.sources.batch import AliasMap, CanonicalRecord, Normalizer, RowError
from farmmargin.domain.sources.manifest import DateFormat, FieldSpec, SourceManifest

# India has no daylight saving; market dates are Indian local calendar dates.
IST = timezone(timedelta(hours=5, minutes=30), "IST")
UNSPECIFIED = "UNSPECIFIED"  # key component when the source gives no variety/grade
IDENTITY_ROLES = ("state", "district", "market", "commodity", "market_date")
PRICE_ROLES = ("min_price", "max_price", "modal_price")
OPTIONAL_ROLES = ("variety", "grade", "arrival_quantity")
_PRICE_KEYS = {"min_price": "min_inr_per_kg", "max_price": "max_inr_per_kg",
               "modal_price": "modal_inr_per_kg"}  # fmt: skip
_EXACT = WORK_CONTEXT.copy()
_EXACT.traps[Inexact] = True
_DATE_PATTERNS = {"iso": r"(\d{4})-(\d{2})-(\d{2})", "dd/mm/yyyy": r"(\d{2})/(\d{2})/(\d{4})"}


class MarketClosure(StrictModel):
    """Reviewed closure (holiday, strike, notified closure) for one market-day."""

    market_id: NonEmpty
    local_date: date
    reason: NonEmpty
    reviewed_by: NonEmpty


def _plain(value: Decimal) -> str:
    """One canonical text per number, so '1850' and '1850.00' never count as a revision."""
    value = _EXACT.normalize(value)
    return "0" if value == 0 else format(value, "f")


def _mass_factor(unit: str | None, *, price: bool) -> Decimal:
    denominator = unit.removeprefix("INR/") if price and unit and unit.startswith("INR/") else None
    name = denominator if price else unit
    if name is None or name not in FACTORS or FACTORS[name][0] != "mass":
        raise ValueError("Market price units must be INR per mass unit; arrivals a mass unit")
    return FACTORS[name][2]


def parse_market_date(text: str, layout: DateFormat) -> date:
    match = re.fullmatch(_DATE_PATTERNS[layout], text)
    if match is None:
        raise RowError("INVALID_VALUE", "date layout")
    a, b, c = (int(group) for group in match.groups())
    try:
        return date(a, b, c) if layout == "iso" else date(c, b, a)
    except ValueError:
        raise RowError("INVALID_VALUE", "impossible date") from None


class MarketSchema:
    """Validated role → column binding for one reviewed market manifest."""

    def __init__(self, manifest: SourceManifest) -> None:
        columns = {f.role: f for f in manifest.fields if f.role is not None}
        known = {*IDENTITY_ROLES, *PRICE_ROLES, *OPTIONAL_ROLES}
        if set(columns) - known or not {*IDENTITY_ROLES, "modal_price"} <= set(columns):
            raise ValueError("Market manifest needs identity roles and modal_price, no others")
        if any(not columns[r].required or columns[r].kind != "text" for r in IDENTITY_ROLES[:4]):
            raise ValueError("Market identity columns must be required text")
        if any(columns[r].kind != "text" for r in ("variety", "grade") if r in columns):
            raise ValueError("Variety and grade columns must be text")
        day = columns["market_date"]
        if not day.required or day.kind != "date" or day.format is None:
            raise ValueError("market_date must be a required date with a declared format")
        # Prices stay optional at the batch gate so a documented closure can be represented.
        for role in (*PRICE_ROLES, "arrival_quantity"):
            if role in columns and (columns[role].required or columns[role].kind != "decimal"):
                raise ValueError("Price and arrival columns must be optional decimals")
        self.factors = {
            role: _mass_factor(columns[role].unit, price=True)
            for role in PRICE_ROLES
            if role in columns
        }
        if "arrival_quantity" in columns:
            _mass_factor(columns["arrival_quantity"].unit, price=False)
        seconds = manifest.stale_after_seconds
        if seconds is None or seconds % 86400:
            raise ValueError("Market staleness must be a whole number of local days")
        self.columns: dict[str, FieldSpec] = columns
        self.date_format: DateFormat = day.format
        self.stale_open_days = seconds // 86400
        self.price_unit = columns["modal_price"].unit or ""


class MarketNormalizer:
    def __init__(
        self, manifest: SourceManifest, aliases: AliasMap, closures: Iterable[MarketClosure]
    ) -> None:
        self.schema = MarketSchema(manifest)
        self._aliases = aliases
        self._closed: dict[str, set[date]] = {}
        for closure in closures:
            self._closed.setdefault(closure.market_id, set()).add(closure.local_date)

    def closed_days(self, market_id: str) -> frozenset[date]:
        return frozenset(self._closed.get(market_id, ()))

    def _cell(self, cells: Mapping[str, str | None], role: str) -> str | None:
        spec = self.schema.columns.get(role)
        return None if spec is None else cells[spec.name]

    def bind(self, partition_date: date, state_id: str | None = None) -> Normalizer:
        """Normalizer for one market-date (and optional state) partition; other rows rejected."""

        def normalize(cells: Mapping[str, str | None], row_number: int) -> CanonicalRecord:
            record = self(cells, row_number)
            if record.natural_key[-1] != partition_date.isoformat() or (
                state_id is not None and dict(record.values)["state_id"] != state_id
            ):
                raise RowError("OUT_OF_PARTITION")
            return record

        return normalize

    def __call__(self, cells: Mapping[str, str | None], row_number: int) -> CanonicalRecord:
        def need(role: str) -> str:
            value = self._cell(cells, role)
            if value is None:
                raise RowError("MISSING_REQUIRED", role)
            return value

        resolve = self._aliases.resolve
        state = resolve("state", need("state"))
        district = resolve("district", need("district"), state)
        # The reported district only scopes the market lookup. The market is the location
        # identity, so a market re-filed under a new district is the same fact, not a conflict.
        day = parse_market_date(need("market_date"), self.schema.date_format)
        market = resolve("market", need("market"), district, on=day)
        crop = resolve("crop", need("commodity"))
        raw_variety, raw_grade = self._cell(cells, "variety"), self._cell(cells, "grade")
        variety = None if raw_variety is None else resolve("variety", raw_variety, crop)
        grade = None if raw_grade is None else resolve("grade", raw_grade, crop)

        raw = {role: self._cell(cells, role) for role in (*PRICE_ROLES, "arrival_quantity")}
        closed = day in self._closed.get(market, ())
        missing: dict[str, str] = {}
        values: dict[str, str | None] = {
            "crop_id": crop, "grade_id": grade, "market_date": day.isoformat(),
            "market_id": market, "source_price_unit": self.schema.price_unit, "state_id": state,
            "variety_id": variety,
        }  # fmt: skip
        for name, value in (("grade_id", grade), ("variety_id", variety)):
            if value is None:
                missing[name] = "NOT_REPORTED"
        if closed:
            # Zero arrivals agree with a closure; any price or positive arrival contradicts it.
            arrival_text = raw["arrival_quantity"]
            if any(raw[r] is not None for r in PRICE_ROLES) or (
                arrival_text is not None and exact_decimal(arrival_text) != 0
            ):
                raise RowError("INVALID_VALUE", "value reported on a documented closure day")
            values["price_status"] = "SOURCE_CLOSED"
        elif raw["modal_price"] is None:
            raise RowError("MISSING_REQUIRED", "modal_price")
        else:
            values["price_status"] = "REPORTED"
        absent = "SOURCE_CLOSED" if closed else "NOT_REPORTED"
        per_kg: dict[str, Decimal] = {}
        for role in PRICE_ROLES:
            text = raw[role]
            if text is None:
                values[_PRICE_KEYS[role]] = None
                missing[_PRICE_KEYS[role]] = absent
                continue
            price = exact_decimal(text)
            if price <= 0:  # a zero or negative mandi price is not a price
                raise RowError("INVALID_VALUE", role)
            per_kg[role] = _EXACT.divide(price, self.schema.factors[role])
            values[_PRICE_KEYS[role]] = _plain(per_kg[role])
        ordered = [per_kg[r] for r in ("min_price", "modal_price", "max_price") if r in per_kg]
        if ordered != sorted(ordered):
            raise RowError("INVALID_VALUE", "min <= modal <= max violated")
        if "arrival_quantity" in self.schema.columns:
            arrival = raw["arrival_quantity"]
            spec = self.schema.columns["arrival_quantity"]
            if arrival is None:
                values["arrival_kg"] = None
                missing["arrival_kg"] = absent
            else:  # a reported zero arrival stays zero
                quantity = normalize_quantity(
                    exact_decimal(arrival), spec.unit or "", expected_dimension="mass",
                    source="observed",
                )  # fmt: skip
                values["arrival_kg"] = _plain(quantity.value)
        # Labels exactly as reported (whitespace-collapsed): lineage, not part of the fact.
        lineage = tuple(sorted({(r, " ".join(need(r).split())) for r in ("district", "market")}))
        return CanonicalRecord.model_validate(
            dict(
                natural_key=(market, crop, variety or UNSPECIFIED, grade or UNSPECIFIED, str(day)),
                values=tuple(sorted(values.items())),
                missing=tuple(sorted(missing.items())),
                effective_at=datetime.combine(day, time(), IST).astimezone(UTC),
                reported=lineage,
            )
        )


def market_freshness(
    latest: date | None, now: datetime, closed_days: Collection[date], max_open_days: int
) -> Freshness:
    """STALE once more than `max_open_days` non-closure local days lack data. None is UNKNOWN."""
    if latest is None:
        return "UNKNOWN"
    if now.tzinfo is None:
        raise ValueError("Timezone-aware time required")
    today = now.astimezone(IST).date()
    gap = (today - latest).days
    if gap > max_open_days + len(closed_days):
        return "STALE"
    open_days = sum(1 for n in range(1, gap + 1) if latest + timedelta(days=n) not in closed_days)
    return "STALE" if open_days > max_open_days else "FRESH"
