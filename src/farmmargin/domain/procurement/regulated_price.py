"""Regulated retail price and counterfeit-risk checks for farm inputs (verify-input VI-11..VI-14).

Pure, deterministic, offline. Prices are never written in code: a statutory MRP comes only from a
REVIEWED rule in `data/reference/procurement/regulated_prices.yaml` (source-cited, effective-dated,
geography-scoped, pack-specific). A printed pack MRP counts only once the farmer confirmed the
reading. Rules:
- Regime per product kind: STATUTORY_MRP (government-notified, e.g. urea), PRINTED_MRP (the
  maximum printed on the pack is the legal ceiling) or no rule on file (= UNKNOWN, not "free").
- Pack size must be the verified net content and must equal the rule's pack; a different pack is
  PACK_MISMATCH, never pro-rated.
- Extra charges are compared only when the rule lists them as legitimate and they are stated
  separately (taxes, levies and charges the notified MRP excludes). Any other extra is excess.
- Geography: the most specific reviewed rule wins (state code over `IN`); none means UNKNOWN.
- A price above the ceiling is ABOVE_CEILING with the exact excess. It is never "counterfeit".
- Counterfeit risk is at most REVIEW_RECOMMENDED. A price anomaly alone can never raise it above
  that, and the system never declares a product counterfeit.
"""

from datetime import date
from enum import StrEnum
from pathlib import Path
from typing import Literal

import yaml
from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import ExactDecimal, StrictModel

ChargeKind = Literal["GST", "STATE_LEVY", "NEEM_COATING", "DELIVERY", "LOADING", "OTHER"]
_GEO = r"^IN(-[A-Z]{2})?$"


class RegulatedPriceRule(StrictModel):
    rule_id: NonEmpty
    product_kind: NonEmpty  # e.g. "urea"; matched exactly, never by name similarity
    regime: Literal["STATUTORY_MRP"]
    pack_net_kg: ExactDecimal = Field(gt=0)
    ceiling_paise: int = Field(gt=0)
    excludes: tuple[ChargeKind, ...] = ()  # charges the notified ceiling does NOT include
    geography: str = Field(pattern=_GEO)
    effective_from: date
    effective_to: date | None = None  # inclusive; None = until superseded
    source_url: NonEmpty = Field(pattern=r"^https://")
    review: Literal["PENDING_REVIEW", "REVIEWED"]
    reviewed_by: str | None = None

    @model_validator(mode="after")
    def reviewed_needs_reviewer(self) -> "RegulatedPriceRule":
        if (self.review == "REVIEWED") != bool(self.reviewed_by):
            raise ValueError("A REVIEWED rule names its reviewer; a pending one does not")
        if self.effective_to is not None and self.effective_to < self.effective_from:
            raise ValueError("effective_to precedes effective_from")
        return self


class RegulatedPriceTable(StrictModel):
    schema_version: Literal["1"]
    printed_mrp_kinds: tuple[NonEmpty, ...] = ()  # kinds whose printed pack MRP is the ceiling
    rules: tuple[RegulatedPriceRule, ...] = ()


def load_regulated_prices(path: Path) -> RegulatedPriceTable:
    return RegulatedPriceTable.model_validate(yaml.safe_load(path.read_text("utf-8")), strict=False)


class Charge(StrictModel):
    kind: ChargeKind
    paise: int = Field(ge=0)


class PriceCheckInput(StrictModel):
    product_kind: NonEmpty
    verified_pack_net_kg: ExactDecimal | None = Field(default=None, gt=0)  # None: not verified
    quoted_pack_price_paise: int = Field(gt=0)  # before the separately stated charges
    charges: tuple[Charge, ...] = ()
    state_code: str = Field(pattern=_GEO)
    as_of: date
    confirmed_printed_mrp_paise: int | None = Field(default=None, gt=0)  # farmer-confirmed reading


class PriceVerdict(StrEnum):
    WITHIN_CEILING = "WITHIN_CEILING"
    ABOVE_CEILING = "ABOVE_CEILING"
    PACK_UNVERIFIED = "PACK_UNVERIFIED"
    PACK_MISMATCH = "PACK_MISMATCH"
    RULE_NOT_REVIEWED = "RULE_NOT_REVIEWED"
    NO_RULE_ON_FILE = "NO_RULE_ON_FILE"


class PriceCheck(StrictModel):
    verdict: PriceVerdict
    regime: Literal["STATUTORY_MRP", "PRINTED_MRP", "NONE"]
    rule_id: str | None = None
    ceiling_paise: int | None = None
    excess_paise: int | None = None
    reasons: tuple[str, ...] = ()


def _applicable(rule: RegulatedPriceRule, kind: str, state: str, on: date) -> bool:
    return (
        rule.product_kind == kind
        and rule.geography in ("IN", state)
        and rule.effective_from <= on
        and (rule.effective_to is None or on <= rule.effective_to)
    )


def check_regulated_price(inp: PriceCheckInput, table: RegulatedPriceTable) -> PriceCheck:
    candidates = [r for r in table.rules if _applicable(r, inp.product_kind, inp.state_code,
                                                         inp.as_of)]  # fmt: skip
    if candidates:
        rule = max(candidates, key=lambda r: (r.geography != "IN", r.effective_from))
        if rule.review != "REVIEWED":
            return PriceCheck(verdict=PriceVerdict.RULE_NOT_REVIEWED, regime="STATUTORY_MRP",
                              rule_id=rule.rule_id)  # fmt: skip
        if inp.verified_pack_net_kg is None:
            return PriceCheck(verdict=PriceVerdict.PACK_UNVERIFIED, regime="STATUTORY_MRP",
                              rule_id=rule.rule_id)  # fmt: skip
        if inp.verified_pack_net_kg != rule.pack_net_kg:
            return PriceCheck(verdict=PriceVerdict.PACK_MISMATCH, regime="STATUTORY_MRP",
                              rule_id=rule.rule_id,
                              reasons=(f"pack {inp.verified_pack_net_kg} kg is not the notified "
                                       f"{rule.pack_net_kg} kg; never pro-rated",))  # fmt: skip
        illegit = [c for c in inp.charges if c.kind not in rule.excludes]
        reasons = [f"charge {c.kind} is not excluded from the notified price" for c in illegit]
        excess = inp.quoted_pack_price_paise - rule.ceiling_paise + sum(c.paise for c in illegit)
        verdict = PriceVerdict.ABOVE_CEILING if excess > 0 else PriceVerdict.WITHIN_CEILING
        return PriceCheck(verdict=verdict, regime="STATUTORY_MRP", rule_id=rule.rule_id,
                          ceiling_paise=rule.ceiling_paise, excess_paise=max(excess, 0),
                          reasons=tuple(reasons))  # fmt: skip
    if inp.product_kind in table.printed_mrp_kinds:
        if inp.confirmed_printed_mrp_paise is None:
            return PriceCheck(verdict=PriceVerdict.NO_RULE_ON_FILE, regime="PRINTED_MRP",
                              reasons=("printed MRP not confirmed by the farmer",))  # fmt: skip
        # A printed MRP is all-inclusive: no stated charge may be added on top of it.
        total = inp.quoted_pack_price_paise + sum(c.paise for c in inp.charges
                                                  if c.kind not in ("DELIVERY", "LOADING"))  # fmt: skip
        excess = total - inp.confirmed_printed_mrp_paise
        verdict = PriceVerdict.ABOVE_CEILING if excess > 0 else PriceVerdict.WITHIN_CEILING
        return PriceCheck(verdict=verdict, regime="PRINTED_MRP",
                          ceiling_paise=inp.confirmed_printed_mrp_paise,
                          excess_paise=max(excess, 0))  # fmt: skip
    return PriceCheck(verdict=PriceVerdict.NO_RULE_ON_FILE, regime="NONE",
                      reasons=("no reviewed price rule; an ordinary market price is not judged",))  # fmt: skip


# ---- counterfeit risk ---------------------------------------------------------------------------
class RiskLevel(StrEnum):
    NO_SIGNAL = "NO_SIGNAL"
    REVIEW_RECOMMENDED = "REVIEW_RECOMMENDED"
    DO_NOT_USE_EXPIRED = "DO_NOT_USE_EXPIRED"  # expiry is a fact on the pack, not a suspicion


class AuthenticitySignals(StrictModel):
    registration: Literal["VERIFIED", "UNKNOWN", "MISMATCH"]
    manufacturer_matches_registration: bool | None  # None: not checked
    batch_expiry: date | None  # None: not read
    as_of: date
    price_anomaly: bool = False  # e.g. far below the regulated ceiling or market range


class AuthenticityResult(StrictModel):
    level: RiskLevel
    reasons: tuple[str, ...]


def counterfeit_risk(s: AuthenticitySignals) -> AuthenticityResult:
    """Never returns a 'counterfeit' verdict. Price alone never exceeds REVIEW_RECOMMENDED."""
    if s.batch_expiry is not None and s.batch_expiry < s.as_of:
        return AuthenticityResult(level=RiskLevel.DO_NOT_USE_EXPIRED,
                                  reasons=("batch expiry date has passed",))  # fmt: skip
    reasons: list[str] = []
    if s.registration == "MISMATCH":
        reasons.append("label does not match the registered product")
    if s.registration == "UNKNOWN":
        reasons.append("registration not verified")
    if s.manufacturer_matches_registration is False:
        reasons.append("manufacturer differs from the registration holder")
    if s.manufacturer_matches_registration is None:
        reasons.append("manufacturer not checked")
    if s.batch_expiry is None:
        reasons.append("expiry not read")
    if s.price_anomaly:
        reasons.append("price anomaly (on its own this proves nothing)")
    level = RiskLevel.REVIEW_RECOMMENDED if reasons else RiskLevel.NO_SIGNAL
    return AuthenticityResult(level=level, reasons=tuple(reasons))
