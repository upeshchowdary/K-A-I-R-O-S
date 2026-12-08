"""F03 purchase firewall, P04 deterministic slice: catalog identity, reviewed label rules,
delivered unit cost and quote validity, need check, robust price cohort, decision codes.
OCR extraction (F03-T02) is P06; real catalog entries and label rules need reviewer curation."""

from farmmargin.domain.procurement.catalog import (
    ActiveIngredient,
    CatalogProduct,
    IdentityMatch,
    IdentityObservation,
    ProductCatalog,
    gtin_valid,
    normalize_name,
)
from farmmargin.domain.procurement.decision import PurchaseCheckResult, decide
from farmmargin.domain.procurement.labels import (
    ApprovedUse,
    LabelCheck,
    LabelRuleRegistry,
    LabelRuleVersion,
    LabelSource,
    UseRequest,
    check_label,
    validate_label_url,
)
from farmmargin.domain.procurement.need import (
    ApprovedRequirement,
    Commitment,
    InventoryLot,
    NeedResult,
    assess_need,
)
from farmmargin.domain.procurement.pricing import (
    PriceAssessment,
    PriceObservation,
    PricePolicy,
    assess_price,
)
from farmmargin.domain.procurement.quotes import (
    PurchasePreview,
    Quote,
    QuoteComparison,
    RankBasis,
    build_preview,
    compare_quotes,
    delivered_unit_cost,
    preview_still_valid,
    superseded_by,
)

__all__ = [
    "ActiveIngredient",
    "ApprovedRequirement",
    "ApprovedUse",
    "CatalogProduct",
    "Commitment",
    "IdentityMatch",
    "IdentityObservation",
    "InventoryLot",
    "LabelCheck",
    "LabelRuleRegistry",
    "LabelRuleVersion",
    "LabelSource",
    "NeedResult",
    "PriceAssessment",
    "PriceObservation",
    "PricePolicy",
    "ProductCatalog",
    "PurchaseCheckResult",
    "PurchasePreview",
    "Quote",
    "QuoteComparison",
    "RankBasis",
    "UseRequest",
    "assess_need",
    "assess_price",
    "build_preview",
    "check_label",
    "compare_quotes",
    "decide",
    "delivered_unit_cost",
    "gtin_valid",
    "normalize_name",
    "preview_still_valid",
    "superseded_by",
    "validate_label_url",
]
