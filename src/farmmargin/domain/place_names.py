"""Find a market's place in one coordinate source, or abstain (CD-P03-03).

A market name such as "Divi (HQ-Avanigadda) APMC" becomes the place where its yard is
("Avanigadda"). Each source is searched on its own, so two sources can confirm each other only
when each picked its candidate independently. Spelling keys fold common transliteration
variants (Kothapeta / Kotapet, Palamaneru / Palamaner). A key that matches several places further
apart than the tolerance is ambiguous: the district hint can narrow it down, and otherwise the
source makes no claim. A wrong guess is worse than no coordinate.
"""

import re
from collections.abc import Iterable, Sequence
from decimal import Decimal

from pydantic import Field

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.locations import distance_m

_PATTERNS = (  # reviewed against every IN-AP market name; first match wins
    re.compile(r"^.+\(HQ-(?P<place>[^)]+)\)\s*APMC$"),  # committee area (HQ-yard town)
    re.compile(r"^.+\sH/Q\s+(?P<place>.+)$"),
    re.compile(r"^(?P<place>.+?)\s+Sub-yard of AMC\s.+$"),
    re.compile(r"^(?P<place>.+?)\s*\((?P<district>[^)]+?)\s+District\)\s*APMC$"),
    re.compile(r"^(?P<place>.+?)\s*\((?:Urban|[^)]*Rural|[^)]*APMC)\)\s*(?:APMC)?$"),
    re.compile(r"^(?P<place>.+?)(?:\s+APMC)?$"),
)


_DOUBLED = re.compile(r"(.)\1+")


class PlaceQuery(StrictModel):
    place: NonEmpty
    district_hint: str | None  # only when the market name itself states a district


def market_place(market_name: str) -> PlaceQuery:
    """The place a market's yard is in, read from the market's reported name."""
    for pattern in _PATTERNS:
        match = pattern.fullmatch(market_name.strip())
        if match:
            groups = match.groupdict()
            return PlaceQuery(place=groups["place"].strip(), district_hint=groups.get("district"))
    raise ValueError("Market name matches no reviewed pattern")


def name_key(text: str) -> str:
    """Transliteration-tolerant key: letters only, no 'h', y->i, w->v, no doubled letters, no
    final vowel. Collisions are expected; they are resolved by distance, never by guessing."""
    letters = re.sub(r"[^a-z]", "", text.lower()).replace("h", "").replace("y", "i")
    letters = re.sub(r"(.)\1+", r"\1", letters.replace("w", "v"))
    return re.sub(r"(?<=.{3})[aeiou]$", "", letters)


def skeleton_key(text: str) -> str:
    """Looser key for a second pass (Pulivendla / Pulivendala): first letter plus consonants."""
    key = name_key(text)
    return key[:1] + _DOUBLED.sub(r"\1", re.sub(r"[aeiou]", "", key[1:]))


def district_key(text: str) -> str:
    """Key for district names as sources write them ("Guntur district", "SPSR Nellore", "Sri Potti Sri Ramulu Nellore district")."""
    text = re.sub(
        r"(?i)\bdistrict\b|\bs\.?\s*p\.?\s*s\.?\s*r\.?\b|\bsri\s+potti\s+sri\s*ramulu\b"
        r"|\bdr\.?\s*b\.?\s*r\.?\s*(?:ambedkar)?\b|\by\.?\s*s\.?\s*r\.?\b",
        " ",
        text,
    )
    return name_key(text)


class Candidate(StrictModel):
    """One source record that could be the place."""

    reference: NonEmpty  # the source's own record ID or name
    name: NonEmpty
    lat: Decimal = Field(ge=-90, le=90)
    lon: Decimal = Field(ge=-180, le=180)
    districts: tuple[str, ...]  # district names as the source gives them, possibly empty
    rank: int = Field(ge=0)  # lower is preferred when candidates agree (e.g. head office first)


class Pick(StrictModel):
    candidate: Candidate | None
    # UNIQUE, AGREEING, DISTRICT_NARROWED, NOT_FOUND, AMBIGUOUS or DISTRICT_MISMATCH; with a
    # SKELETON_ prefix when only the looser key matched
    reason: str


def _spread(items: Sequence[Candidate]) -> float:
    return max(
        (distance_m(a.lat, a.lon, b.lat, b.lon) for i, a in enumerate(items) for b in items[i + 1:]),
        default=0.0,
    )  # fmt: skip


def _best(items: Sequence[Candidate]) -> Candidate:
    return min(items, key=lambda c: (c.rank, c.reference))


def pick(
    query: PlaceQuery, candidates: Iterable[Candidate], district_names: Iterable[str],
    *, tolerance_m: int, require_district: bool,
) -> Pick:  # fmt: skip
    """Choose this source's candidate for the place, or abstain. With `require_district`, a
    candidate whose stated districts are all different from the market's is refused, so two
    sources cannot agree on a same-named place elsewhere."""
    if tolerance_m < 0:
        raise ValueError("Tolerance must be nonnegative")
    pool, prefix = list(candidates), ""
    found = sorted((c for c in pool if name_key(c.name) == name_key(query.place)),
                   key=lambda c: c.reference)  # fmt: skip
    if not found:  # second pass with the looser key; its picks are labelled as such
        prefix = "SKELETON_"
        found = sorted((c for c in pool if skeleton_key(c.name) == skeleton_key(query.place)),
                       key=lambda c: c.reference)  # fmt: skip
    if not found:
        return Pick(candidate=None, reason="NOT_FOUND")
    wanted = {district_key(d) for d in (*district_names, query.district_hint or "") if d.strip()}

    def in_district(c: Candidate) -> bool:
        return bool(wanted & {district_key(d) for d in c.districts})

    if _spread(found) <= tolerance_m:
        best, reason = _best(found), "UNIQUE" if len(found) == 1 else "AGREEING"
    else:
        narrowed = [c for c in found if in_district(c)]
        if not narrowed or _spread(narrowed) > tolerance_m:
            return Pick(candidate=None, reason=prefix + "AMBIGUOUS")
        best, reason = _best(narrowed), "DISTRICT_NARROWED"
    if require_district and best.districts and not in_district(best):
        return Pick(candidate=None, reason=prefix + "DISTRICT_MISMATCH")
    return Pick(candidate=best, reason=prefix + reason)
