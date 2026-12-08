"""F03 product catalog and deterministic identity matching (MASTER_SPEC §8 F03 step 1).

Identity is anchored only by an exact catalog key: product id, a check-digit-valid GTIN, or an
official registration number, on an APPROVED catalog entry. Names and aliases are never enough
on their own (F03-T03): a name hit is a CANDIDATE that needs farmer confirmation *and* matching
formulation and concentration. Observed label text (for example OCR) can only confirm or contradict
the anchor; it can never override a verified registration (F03-T02). Several products sharing a
name stay ambiguous; nothing is picked for the user.
"""

import re
import unicodedata
from decimal import Decimal
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.numeric import ExactDecimal, StrictModel
from farmmargin.core.units import NormalizedQuantity

Category = Literal["PESTICIDE", "FERTILIZER", "SEED", "BIOLOGICAL", "OTHER"]
ConcentrationUnit = Literal["PCT_W_W", "PCT_W_V", "G_PER_L", "G_PER_KG"]
CatalogStatus = Literal["DRAFT", "REVIEWED", "APPROVED", "RETIRED"]
MatchStatus = Literal["EXACT", "CANDIDATE", "CONFLICT", "NOT_FOUND"]
ObservationSource = Literal["USER_SELECTED", "BARCODE_SCAN", "MANUAL_ENTRY", "OCR"]

LABEL_RULE_CATEGORIES: frozenset[str] = frozenset({"PESTICIDE"})


def normalize_name(text: str) -> str:
    """Casefold, NFKC, collapse punctuation/whitespace. Deterministic; no fuzzy similarity."""
    t = unicodedata.normalize("NFKC", text).casefold()
    t = re.sub(r"[^\w%]+", " ", t)
    return " ".join(t.split())


def normalize_registration(text: str) -> str:
    return re.sub(r"[\s\-/.]+", "", unicodedata.normalize("NFKC", text)).upper()


def gtin_valid(code: str) -> bool:
    """GS1 GTIN-8/12/13/14 mod-10 check digit."""
    if not code.isdigit() or len(code) not in (8, 12, 13, 14):
        return False
    digits = [int(c) for c in code]
    body, check = digits[:-1], digits[-1]
    total = sum(d * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return (10 - total % 10) % 10 == check


class ActiveIngredient(StrictModel):
    name: NonEmpty
    concentration: ExactDecimal = Field(gt=0)
    unit: ConcentrationUnit

    @model_validator(mode="after")
    def bounded(self) -> "ActiveIngredient":
        if self.unit in ("PCT_W_W", "PCT_W_V") and self.concentration > 100:
            raise ValueError("Percentage concentration cannot exceed 100")
        return self

    def key(self) -> tuple[str, Decimal, str]:
        return (normalize_name(self.name), self.concentration.normalize(), self.unit)


class CatalogProduct(StrictModel):
    product_id: NonEmpty
    brand: NonEmpty
    name: NonEmpty
    aliases: frozenset[str] = frozenset()
    category: Category
    formulation: NonEmpty | None = None  # e.g. EC, WP, SC, GR
    active_ingredients: tuple[ActiveIngredient, ...] = ()
    registration_no: NonEmpty | None = None
    gtins: frozenset[str] = frozenset()
    pack_sizes: tuple[NormalizedQuantity, ...] = Field(min_length=1)
    status: CatalogStatus
    reviewed_by: NonEmpty | None = None
    reviewed_at: UTCInstant | None = None

    @model_validator(mode="after")
    def coherent(self) -> "CatalogProduct":
        for g in self.gtins:
            if not gtin_valid(g):
                raise ValueError(f"Invalid GTIN check digit: {g}")
        for p in self.pack_sizes:
            if p.dimension not in ("mass", "volume") or p.value <= 0:
                raise ValueError("Pack size must be a positive verified mass or volume")
        if self.status == "APPROVED" and not (self.reviewed_by and self.reviewed_at):
            raise ValueError("APPROVED catalog entries need a reviewer and review time")
        if self.category in LABEL_RULE_CATEGORIES and not (
            self.registration_no and self.active_ingredients and self.formulation
        ):
            raise ValueError("Pesticides need registration, formulation and active ingredients")
        names = [a.key()[0] for a in self.active_ingredients]
        if len(names) != len(set(names)):
            raise ValueError("Duplicate active ingredient")
        return self

    @property
    def needs_label_rules(self) -> bool:
        return self.category in LABEL_RULE_CATEGORIES

    def entry_sha256(self) -> str:
        return canonical_hash(self.model_dump(mode="json"))


class IdentityObservation(StrictModel):
    """What the user or a document claims. Every field is optional evidence, not truth."""

    source: ObservationSource
    product_id: NonEmpty | None = None
    gtin: NonEmpty | None = None
    registration_no: NonEmpty | None = None
    name_text: NonEmpty | None = None
    formulation: NonEmpty | None = None
    active_ingredients: tuple[ActiveIngredient, ...] = ()
    confirmed_by_user: bool = False


class IdentityMatch(StrictModel):
    status: MatchStatus
    product: CatalogProduct | None = None
    candidates: tuple[str, ...] = ()
    reasons: tuple[str, ...] = ()
    catalog_entry_sha256: str | None = None


class ProductCatalog:
    def __init__(self, products: list[CatalogProduct]) -> None:
        self._by_id: dict[str, CatalogProduct] = {}
        self._by_gtin: dict[str, CatalogProduct] = {}
        self._by_reg: dict[str, CatalogProduct] = {}
        self._by_name: dict[str, list[CatalogProduct]] = {}
        for p in products:
            if p.product_id in self._by_id:
                raise ValueError(f"Duplicate product_id {p.product_id}")
            self._by_id[p.product_id] = p
            for g in p.gtins:
                if g in self._by_gtin:
                    raise ValueError(f"GTIN {g} assigned to two products")
                self._by_gtin[g] = p
            if p.registration_no:
                reg = normalize_registration(p.registration_no)
                if reg in self._by_reg:
                    raise ValueError(f"Registration {reg} assigned to two products")
                self._by_reg[reg] = p
            for n in {p.name, f"{p.brand} {p.name}", *p.aliases}:
                self._by_name.setdefault(normalize_name(n), []).append(p)

    def get(self, product_id: str) -> CatalogProduct | None:
        return self._by_id.get(product_id)

    def identify(self, obs: IdentityObservation) -> IdentityMatch:
        anchors: dict[str, CatalogProduct] = {}
        reasons: list[str] = []
        if obs.product_id is not None:
            p = self._by_id.get(obs.product_id)
            if p is None:
                reasons.append("PRODUCT_ID_NOT_IN_CATALOG")
            else:
                anchors["product_id"] = p
        if obs.gtin is not None:
            if not gtin_valid(obs.gtin):
                reasons.append("GTIN_CHECK_DIGIT_INVALID")
            elif (p := self._by_gtin.get(obs.gtin)) is not None:
                anchors["gtin"] = p
            else:
                reasons.append("GTIN_NOT_IN_CATALOG")
        reg_obs = normalize_registration(obs.registration_no) if obs.registration_no else None
        if reg_obs is not None and (p := self._by_reg.get(reg_obs)) is not None:
            anchors["registration_no"] = p

        distinct = {p.product_id: p for p in anchors.values()}
        if len(distinct) > 1:
            return IdentityMatch(
                status="CONFLICT",
                candidates=tuple(sorted(distinct)),
                reasons=(*reasons, "IDENTIFIERS_POINT_TO_DIFFERENT_PRODUCTS"),
            )
        if distinct:
            product = next(iter(distinct.values()))
            conflicts = self._contradictions(product, obs, reg_obs)
            if conflicts:
                return IdentityMatch(
                    status="CONFLICT",
                    candidates=(product.product_id,),
                    reasons=(*reasons, *conflicts),
                )
            if product.status != "APPROVED":
                return IdentityMatch(
                    status="CANDIDATE",
                    candidates=(product.product_id,),
                    reasons=(*reasons, f"CATALOG_ENTRY_{product.status}"),
                )
            return IdentityMatch(
                status="EXACT",
                product=product,
                candidates=(product.product_id,),
                reasons=tuple(reasons),
                catalog_entry_sha256=product.entry_sha256(),
            )
        if reg_obs is not None:
            reasons.append("REGISTRATION_NOT_IN_CATALOG")

        # name/alias path: candidate only, unless confirmed and fully consistent
        hits = self._by_name.get(normalize_name(obs.name_text), []) if obs.name_text else []
        unique = {p.product_id: p for p in hits}
        if not unique:
            return IdentityMatch(status="NOT_FOUND", reasons=(*reasons, "NO_EXACT_IDENTIFIER"))
        if len(unique) > 1:
            return IdentityMatch(
                status="CANDIDATE",
                candidates=tuple(sorted(unique)),
                reasons=(*reasons, "NAME_MATCHES_SEVERAL_PRODUCTS"),
            )
        product = next(iter(unique.values()))
        conflicts = self._contradictions(product, obs, reg_obs)
        if conflicts:
            return IdentityMatch(
                status="CONFLICT", candidates=(product.product_id,), reasons=(*reasons, *conflicts)
            )
        complete = (
            obs.confirmed_by_user
            and product.status == "APPROVED"
            and not product.needs_label_rules  # a regulated product needs an exact identifier
            and (product.formulation is None or obs.formulation is not None)
            and (not product.active_ingredients or bool(obs.active_ingredients))
        )
        if complete:
            return IdentityMatch(
                status="EXACT",
                product=product,
                candidates=(product.product_id,),
                reasons=(*reasons, "NAME_CONFIRMED_WITH_COMPOSITION"),
                catalog_entry_sha256=product.entry_sha256(),
            )
        return IdentityMatch(
            status="CANDIDATE",
            candidates=(product.product_id,),
            reasons=(*reasons, "NAME_MATCH_REQUIRES_CONFIRMATION"),
        )

    @staticmethod
    def _contradictions(
        p: CatalogProduct, obs: IdentityObservation, reg_obs: str | None
    ) -> list[str]:
        out: list[str] = []
        if (
            reg_obs is not None
            and p.registration_no
            and reg_obs != normalize_registration(p.registration_no)
        ):
            out.append("OBSERVED_REGISTRATION_CONTRADICTS_CATALOG")
        if reg_obs is not None and not p.registration_no:
            out.append("REGISTRATION_OBSERVED_FOR_UNREGISTERED_ENTRY")
        if (
            obs.formulation is not None
            and p.formulation is not None
            and normalize_name(obs.formulation) != normalize_name(p.formulation)
        ):
            out.append("FORMULATION_MISMATCH")
        observed_ai = {a.key() for a in obs.active_ingredients}
        if observed_ai and observed_ai != {a.key() for a in p.active_ingredients}:
            out.append("ACTIVE_INGREDIENT_OR_CONCENTRATION_MISMATCH")
        return out
