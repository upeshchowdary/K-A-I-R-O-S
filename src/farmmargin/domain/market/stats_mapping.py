"""Era-safe region, season and crop-basis rules for DES regional crop statistics (F08 inputs).

A statistics row names a district, a crop year, a season and a crop in free text. Before it can
support a regional claim it must resolve to exactly one district *version* (same territory for the
whole crop year), one season granularity and a crop whose production basis matches mandi arrivals.
Anything else is quarantined with a reason, never guessed and never counted as zero.
"""

import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date
from enum import StrEnum
from typing import Literal

from farmmargin.domain.admin import AdminHistory
from farmmargin.domain.sources.aliases import AliasRow, CropCatalog, fold

_CROP_YEAR = re.compile(r"(\d{4})-(\d{2}|\d{4})")


class Quarantine(StrEnum):
    BAD_CROP_YEAR = "BAD_CROP_YEAR"
    BEFORE_FIRST_ERA = "BEFORE_FIRST_ERA"  # undivided-state years: other territory, other labels
    STRADDLES_ERA = "STRADDLES_ERA"  # boundary changed inside the crop year
    UNKNOWN_DISTRICT_LABEL = "UNKNOWN_DISTRICT_LABEL"
    DISTRICT_NOT_IN_ERA = "DISTRICT_NOT_IN_ERA"
    UNKNOWN_SEASON = "UNKNOWN_SEASON"
    MIXED_GRANULARITY = "MIXED_GRANULARITY"


class SeasonKind(StrEnum):
    KHARIF = "KHARIF"
    RABI = "RABI"
    SUMMER = "SUMMER"
    AUTUMN = "AUTUMN"
    WINTER = "WINTER"
    WHOLE_YEAR = "WHOLE_YEAR"


_SEASONS = {fold(s.value.replace("_", " ")): s for s in SeasonKind}


def season_of(label: str) -> SeasonKind | None:
    """Fixed vocabulary of Indian agricultural seasons; unknown labels return None (quarantine)."""
    return _SEASONS.get(fold(label))


def crop_year_window(crop_year: str) -> tuple[date, date] | None:
    """Indian agricultural year `YYYY-YY`: 1 July YYYY .. 30 June YYYY+1. Bare years are ambiguous."""
    match = _CROP_YEAR.fullmatch(crop_year.strip())
    if match is None:
        return None
    start = int(match.group(1))
    end = match.group(2)
    if int(end) != (start + 1 if len(end) == 4 else (start + 1) % 100):  # 1999-00 is valid
        return None
    return date(start, 7, 1), date(start + 1, 6, 30)


_BARE_YEAR = re.compile(r"(\d{4})(?:\.0+)?")


def source_crop_year(raw: str, convention: Literal["start_year"] | None) -> str:
    """Rewrite a source's bare year to `YYYY-YY` only under a reviewed per-source convention.

    Without a convention the raw text is returned and `crop_year_window` rejects it (fail-closed).
    """
    match = _BARE_YEAR.fullmatch(raw.strip())
    if match is None or convention is None:
        return raw.strip()
    start = int(match.group(1))
    return f"{start}-{(start + 1) % 100:02d}"


@dataclass(frozen=True)
class RegionResolution:
    region_id: str | None  # "<district_id>@<era>": one territory for the whole crop year
    reason: Quarantine | None


def resolve_region(history: AdminHistory, district_label: str, crop_year: str) -> RegionResolution:
    window = crop_year_window(crop_year)
    if window is None:
        return RegionResolution(None, Quarantine.BAD_CROP_YEAR)
    start, end = window
    first = min(era.valid_from for era in history.eras)
    if start < first:
        return RegionResolution(None, Quarantine.BEFORE_FIRST_ERA)
    era_start, era_end = history.era_on(start), history.era_on(end)
    if era_start is None or era_end is None or era_start.era != era_end.era:
        return RegionResolution(None, Quarantine.STRADDLES_ERA)
    version = history.resolve(district_label, start)
    if version is not None:
        return RegionResolution(version.key, None)
    known = any(history.resolve(district_label, era.valid_from) for era in history.eras)
    return RegionResolution(
        None, Quarantine.DISTRICT_NOT_IN_ERA if known else Quarantine.UNKNOWN_DISTRICT_LABEL
    )


def granularity_conflicts(
    rows: Iterable[tuple[str, str, str, SeasonKind]],
) -> frozenset[tuple[str, str, str]]:
    """(region, crop, crop_year) keys that mix WHOLE_YEAR with seasonal rows (would double count)."""
    kinds: dict[tuple[str, str, str], set[SeasonKind]] = {}
    for region, crop, year, season in rows:
        kinds.setdefault((region, crop, year), set()).add(season)
    return frozenset(
        key for key, found in kinds.items() if SeasonKind.WHOLE_YEAR in found and len(found) > 1
    )


# Production bases the normalizer's blanket "tonnes" label cannot guarantee. A crop matching one of
# these is never MAPPED to a mandi commodity without a reviewed conversion; it stays REVIEW.
_BASIS_REVIEW: tuple[tuple[re.Pattern[str], str], ...] = tuple(
    (re.compile(pattern), reason)
    for pattern, reason in (
        (r"\b(rice|paddy)\b", "rice vs paddy needs a reviewed milling factor"),
        (r"\bcotton\b", "lint in bales vs kapas needs a reviewed conversion"),
        (r"\bcoconut\b", "reported in nuts, not tonnes"),
        (r"\b(groundnut|peanut)\b", "pods vs kernels differ by shelling ratio"),
        (r"\b(jute|mesta)\b", "reported in bales"),
        (r"\b(areca|arecanut|cashew|cashewnut)\b", "raw vs processed nut basis differs"),
    )
)


def basis_review_reason(crop_name: str) -> str | None:
    text = fold(crop_name)
    return next((reason for pattern, reason in _BASIS_REVIEW if pattern.search(text)), None)


def candidate_crop_rows(
    crop_counts: Mapping[str, int], catalog: CropCatalog
) -> tuple[AliasRow, ...]:
    """Candidate (PENDING-review) crop aliases from observed DES crop names, with row counts.

    MAPPED only on an exact folded name match to exactly one catalog crop AND no basis concern.
    """
    by_name: dict[str, list[str]] = {}
    for crop in catalog.crops:
        by_name.setdefault(fold(crop.name), []).append(crop.crop_id)
    rows = []
    for name, count in sorted(crop_counts.items()):
        ids = by_name.get(fold(name), [])
        reason = basis_review_reason(name)
        if len(ids) == 1 and reason is None:
            rows.append(AliasRow(kind="crop", alias=name, canonical_id=ids[0], status="MAPPED",
                                 note=f"{count} rows"))  # fmt: skip
            continue
        why = reason or (
            "no catalog crop with this exact name" if not ids else "several catalog crops"
        )
        rows.append(AliasRow(kind="crop", alias=name, canonical_id=ids[0] if ids else "UNMAPPED",
                             status="REVIEW", note=f"{count} rows; {why}"))  # fmt: skip
    return tuple(rows)
