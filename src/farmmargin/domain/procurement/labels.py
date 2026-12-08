"""F03 reviewed label rules for regulated inputs (MASTER_SPEC §8 F03 step 2; F03-T03).

A label rule version is reviewer-curated from an official, source-hashed document (CIB&RC / PPQS
label and registration status). Each check returns ALLOW / DENY / UNKNOWN / REVIEW_REQUIRED with a
reason; the overall verdict is DENY if any rule denies, else UNKNOWN if any decisive fact or
evidence is missing, else REVIEW_REQUIRED, else ALLOW. Nothing here computes or suggests a dose: the
reviewed label dose text is carried verbatim as a reference, never parsed or scaled.
"""

from datetime import date, datetime
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty, UTCInstant, canonical_hash
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.procurement.catalog import IdentityMatch, normalize_registration

Verdict = Literal["ALLOW", "DENY", "UNKNOWN", "REVIEW_REQUIRED"]
RegulatoryStatus = Literal["REGISTERED", "SUSPENDED", "WITHDRAWN", "BANNED"]
LABEL_DOMAINS: frozenset[str] = frozenset({"ppqs.gov.in", "cibrc.nic.in", "agriwelfare.gov.in"})


def validate_label_url(url: str) -> str:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or parts.username or parts.password or parts.port is not None:
        raise ValueError("Label source must be plain https without credentials or port")
    if not any(host == d or host.endswith("." + d) for d in LABEL_DOMAINS):
        raise ValueError(f"Host {host!r} is not an allowlisted label authority")
    return url


class LabelSource(StrictModel):
    url: NonEmpty
    authority: NonEmpty
    document_sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    retrieved_at: UTCInstant

    @model_validator(mode="after")
    def official(self) -> "LabelSource":
        validate_label_url(self.url)
        return self


class ApprovedUse(StrictModel):
    crop_id: NonEmpty
    targets: frozenset[str] = Field(min_length=1)  # reviewed pest/disease/weed ids
    stages: frozenset[str] | None = None  # None: the label does not restrict crop stage
    pre_harvest_interval_days: int | None = Field(default=None, ge=0)
    max_applications_per_season: int | None = Field(default=None, ge=1)
    expert_review_required: bool = False
    label_dose_text: NonEmpty | None = None  # verbatim reviewed label text; never parsed


class LabelRuleVersion(StrictModel):
    registration_no: NonEmpty
    label_version: NonEmpty
    regulatory_status: RegulatoryStatus
    registration_valid_until: date | None = None  # inclusive last valid day
    effective_from: date
    effective_to: date | None = None  # exclusive
    status: Literal["DRAFT", "REVIEWED", "PUBLISHED", "WITHDRAWN"]
    reviewed_by: NonEmpty | None = None
    reviewed_at: UTCInstant | None = None
    review_valid_until: UTCInstant | None = None
    sources: tuple[LabelSource, ...] = Field(min_length=1)
    uses: tuple[ApprovedUse, ...] = ()

    @model_validator(mode="after")
    def coherent(self) -> "LabelRuleVersion":
        if self.effective_to is not None and self.effective_to <= self.effective_from:
            raise ValueError("effective_to must be after effective_from")
        if self.status == "PUBLISHED" and not (
            self.reviewed_by and self.reviewed_at and self.review_valid_until
        ):
            raise ValueError("PUBLISHED label versions need reviewer, review time and expiry")
        if self.regulatory_status == "REGISTERED" and self.status == "PUBLISHED" and not self.uses:
            raise ValueError("A published registered label needs at least one approved use")
        crops = [u.crop_id for u in self.uses]
        if len(crops) != len(set(crops)):
            raise ValueError("One approved-use entry per crop")
        return self

    def covers(self, on: date) -> bool:
        return self.effective_from <= on and (self.effective_to is None or on < self.effective_to)

    def version_sha256(self) -> str:
        return canonical_hash(self.model_dump(mode="json"))


class LabelRuleRegistry:
    def __init__(self, versions: list[LabelRuleVersion]) -> None:
        self._by_reg: dict[str, list[LabelRuleVersion]] = {}
        for v in versions:
            self._by_reg.setdefault(normalize_registration(v.registration_no), []).append(v)
        for reg, vs in self._by_reg.items():
            live = [v for v in vs if v.status == "PUBLISHED"]
            for i, a in enumerate(live):
                for b in live[i + 1 :]:
                    a_end, b_end = a.effective_to or date.max, b.effective_to or date.max
                    if a.effective_from < b_end and b.effective_from < a_end:
                        raise ValueError(f"Overlapping published label versions for {reg}")

    def current(self, registration_no: str, on: date) -> tuple[LabelRuleVersion | None, str | None]:
        vs = self._by_reg.get(normalize_registration(registration_no), [])
        covering = [v for v in vs if v.covers(on)]
        published = [v for v in covering if v.status == "PUBLISHED"]
        if published:
            return published[0], None
        if any(v.status == "WITHDRAWN" for v in covering):
            return None, "LABEL_VERSION_WITHDRAWN"
        if covering:
            return None, "LABEL_VERSION_NOT_PUBLISHED"
        return None, "NO_LABEL_VERSION_FOR_DATE" if vs else "UNKNOWN_REGISTRATION"


class UseRequest(StrictModel):
    """Facts from the farm twin; None means not recorded (never treated as zero or 'any')."""

    crop_id: NonEmpty | None
    target_id: NonEmpty | None = None
    stage: NonEmpty | None = None
    days_to_planned_harvest: int | None = Field(default=None, ge=0)
    applications_this_season: int | None = Field(default=None, ge=0)


class RuleCheck(StrictModel):
    rule: NonEmpty
    verdict: Verdict
    reason: NonEmpty


class LabelCheck(StrictModel):
    verdict: Verdict | Literal["NOT_APPLICABLE"]
    checks: tuple[RuleCheck, ...]
    registration_no: str | None = None
    label_version: str | None = None
    label_version_sha256: str | None = None
    label_dose_text: str | None = None  # reference only, shown with the label citation


def _overall(checks: list[RuleCheck]) -> Verdict:
    verdicts = {c.verdict for c in checks}
    for v in ("DENY", "UNKNOWN", "REVIEW_REQUIRED"):
        if v in verdicts:
            return v
    return "ALLOW"


def check_label(
    identity: IdentityMatch, request: UseRequest, registry: LabelRuleRegistry, as_of: datetime
) -> LabelCheck:
    on = as_of.date()
    if identity.status != "EXACT" or identity.product is None:
        c = RuleCheck(rule="identity", verdict="UNKNOWN", reason=f"IDENTITY_{identity.status}")
        return LabelCheck(verdict="UNKNOWN", checks=(c,))
    product = identity.product
    if not product.needs_label_rules:
        return LabelCheck(verdict="NOT_APPLICABLE", checks=())
    assert product.registration_no is not None  # enforced by CatalogProduct
    version, why = registry.current(product.registration_no, on)
    if version is None:
        c = RuleCheck(rule="label_version", verdict="UNKNOWN", reason=why or "NO_LABEL_VERSION")
        return LabelCheck(verdict="UNKNOWN", checks=(c,), registration_no=product.registration_no)

    checks: list[RuleCheck] = []

    def add(rule: str, verdict: Verdict, why: str) -> None:
        checks.append(RuleCheck(rule=rule, verdict=verdict, reason=why))

    if version.regulatory_status != "REGISTERED":
        add("regulatory_status", "DENY", f"PRODUCT_{version.regulatory_status}")
    elif version.registration_valid_until is not None and on > version.registration_valid_until:
        add("regulatory_status", "DENY", "REGISTRATION_EXPIRED")
    else:
        add("regulatory_status", "ALLOW", "REGISTERED")
    assert version.review_valid_until is not None
    if as_of > version.review_valid_until:
        add("review_freshness", "REVIEW_REQUIRED", "LABEL_REVIEW_STALE")

    use: ApprovedUse | None = None
    if request.crop_id is None:
        add("crop", "UNKNOWN", "CROP_NOT_RECORDED")
    else:
        use = next((u for u in version.uses if u.crop_id == request.crop_id), None)
        add("crop", "ALLOW" if use else "DENY", "CROP_ON_LABEL" if use else "CROP_NOT_ON_LABEL")
    if use is not None:
        if request.target_id is None:
            add("target", "UNKNOWN", "TARGET_NOT_RECORDED")
        elif request.target_id in use.targets:
            add("target", "ALLOW", "TARGET_ON_LABEL")
        else:
            add("target", "DENY", "TARGET_NOT_ON_LABEL")
        if use.stages is not None:
            if request.stage is None:
                add("stage", "UNKNOWN", "STAGE_NOT_RECORDED")
            else:
                ok = request.stage in use.stages
                add(
                    "stage",
                    "ALLOW" if ok else "DENY",
                    "STAGE_ON_LABEL" if ok else "STAGE_NOT_ON_LABEL",
                )
        if use.pre_harvest_interval_days is not None:
            if request.days_to_planned_harvest is None:
                add("pre_harvest_interval", "UNKNOWN", "HARVEST_DATE_NOT_RECORDED")
            elif request.days_to_planned_harvest < use.pre_harvest_interval_days:
                add("pre_harvest_interval", "DENY", "INSIDE_PRE_HARVEST_INTERVAL")
            else:
                add("pre_harvest_interval", "ALLOW", "OUTSIDE_PRE_HARVEST_INTERVAL")
        if use.max_applications_per_season is not None:
            if request.applications_this_season is None:
                add("application_count", "UNKNOWN", "APPLICATIONS_NOT_RECORDED")
            elif request.applications_this_season >= use.max_applications_per_season:
                add("application_count", "DENY", "MAX_APPLICATIONS_REACHED")
            else:
                add("application_count", "ALLOW", "BELOW_MAX_APPLICATIONS")
        if use.expert_review_required:
            add("expert_review", "REVIEW_REQUIRED", "LABEL_REQUIRES_EXPERT_REVIEW")
    verdict = _overall(checks)
    return LabelCheck(
        verdict=verdict,
        checks=tuple(checks),
        registration_no=version.registration_no,
        label_version=version.label_version,
        label_version_sha256=version.version_sha256(),
        label_dose_text=use.label_dose_text if (use and verdict == "ALLOW") else None,
    )
