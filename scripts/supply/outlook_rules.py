"""The F08 supply outlook rules, as fixed in docs/models/f08-supply-outlook.md. Pure functions.

A month is an integer `year * 12 + month - 1`, so runs that cross New Year need no special case.
Arrivals: {mandi: {month: quantity}}. Prices: {series: {month: rupees per quintal}}.
"""

import math
from collections import Counter
from collections.abc import Set as AbstractSet
from statistics import fmean, median

FILLER = 10  # cells this small are typed-in filler, not trade (see the unit check)
MIN_MONTHS, MIN_TOTAL, MIN_YEARS, JUMP = 4, 500, 5, 4.0
MAX_RUN = 4
DROP = 0.97


def crop_year(total_month: int, start: int) -> int:
    """The calendar year in which the crop year holding this month began (start: 1 to 12)."""
    return (total_month - (start - 1)) // 12


def site_gaps(crops: list[dict[str, dict[int, float]]]) -> set[int]:
    """Months the site itself lost: under a quarter of the usual number of mandis hold any crop at all.

    A month nobody reported is not a month without crop. Found from who reported, never from how much.
    """
    who: dict[int, set[str]] = {}
    for arrivals in crops:
        for name, cells in arrivals.items():
            for month in cells:
                who.setdefault(month, set()).add(name)
    if not who:
        return set()
    span = range(min(who), max(who) + 1)
    count = {m: len(who.get(m, ())) for m in span}
    return {
        m
        for m in span
        if count[m] < median(count[o] for o in range(m - 12, m + 13) if o != m and o in count) / 4
    }


def counted_years(
    cells: dict[int, float], start: int, last_full: int, gaps: AbstractSet[int] = frozenset()
) -> dict[int, list[float]]:
    """{crop year: 12 calendar-month quantities} for the years of one mandi that can be trusted."""
    years: dict[int, list[float]] = {}
    for month, qty in cells.items():
        if qty > FILLER:
            years.setdefault(crop_year(month, start), [0.0] * 12)[month % 12] += qty
    good = {
        y: v
        for y, v in years.items()
        if (y + 1) * 12 + start - 2 <= last_full
        and sum(q > 0 for q in v) >= MIN_MONTHS
        and sum(v) >= MIN_TOTAL
    }

    def far(a: int, b: int) -> bool:
        ratio = sum(good[a]) / sum(good[b])
        return max(ratio, 1 / ratio) > JUMP

    # a lone spike or hole is dropped; a lasting change of scale has one neighbour near it and stays
    # and a year holding a month the site lost is not a complete year
    return {
        y: v
        for y, v in good.items()
        if not any(crop_year(g, start) == y for g in gaps)
        and (
            not (sides := [o for o in (y - 1, y + 1) if o in good])
            or not all(far(y, o) for o in sides)
        )
    }


def shares_by_year(
    arrivals: dict[str, dict[int, float]],
    start: int,
    last_full: int,
    gaps: AbstractSet[int] = frozenset(),
):
    """({year: 12 shares}, {mandi: {year: 12 shares}}) from mandis with enough counted years."""
    mandis = {}
    for name, cells in arrivals.items():
        years = counted_years(cells, start, last_full, gaps)
        if len(years) >= MIN_YEARS:
            mandis[name] = {y: [q / sum(v) for q in v] for y, v in years.items()}
    every = sorted({y for v in mandis.values() for y in v})
    crop = {
        y: [fmean(v[y][m] for v in mandis.values() if y in v) for m in range(12)] for y in every
    }
    return crop, mandis


def run(start: int, length: int) -> list[int]:
    return [(start + i) % 12 for i in range(length)]


def rush(shares: list[list[float]]) -> list[int] | None:
    """Shortest run of months holding half the arrivals; None when it takes more than MAX_RUN."""
    if not shares:
        return None
    mean = [fmean(s[m] for s in shares) for m in range(12)]
    for length in range(1, MAX_RUN + 1):
        held, start = max((sum(mean[m] for m in run(s, length)), -s) for s in range(12))
        if held >= 0.5:
            return run(-start, length)
    return None


def crowded(share: list[float], months: list[int]) -> bool:
    return sum(share[m] for m in months) >= len(months) / 12 * 1.5


def test_arrivals(crop: dict[int, list[float]]) -> dict:
    years, right, base = [], 0, []
    for y, share in crop.items():
        months = rush([s for o, s in crop.items() if o != y])
        if months is None:
            continue
        ok = crowded(share, months)
        years.append({"year": y, "right": ok})
        right += ok
        base.append(fmean(crowded(share, run(s, len(months))) for s in range(12)))
    n = len(years)
    hit, base_rate = (right / n, fmean(base)) if n else (0.0, 0.0)
    return {"years": n, "right": right, "hit": hit, "base": base_rate, "each": years,
            "pass": n >= 5 and hit >= 0.75 and hit - base_rate >= 0.25}  # fmt: skip


def dip(prices: dict[int, float], first: int, length: int, moving: bool = False) -> float | None:
    """Rush price over the price of the other months around it, both sides weighing the same.

    `moving` leaves out a series that shows fewer than 3 different prices in the 12 months: a mandi
    that repeats one typed price says nothing about the market. It serves the later check only.
    """
    before = (12 - length) // 2
    after = 12 - length - before
    inside = [prices[m] for m in range(first, first + length) if m in prices]
    left = [prices[m] for m in range(first - before, first) if m in prices]
    right = [prices[m] for m in range(first + length, first + length + after) if m in prices]
    if len(inside) * 2 < length or len(left) < 2 or len(right) < 2:
        return None
    if moving and len({*inside, *left, *right}) < 3:
        return None
    return fmean(inside) / ((fmean(left) + fmean(right)) / 2)


def dips_by_year(
    prices: dict[tuple, dict[int, float]], months: list[int], last_full: int, moving: bool = False
) -> dict[int, dict]:
    """{calendar year the rush begins in: median dip over 3 or more series}."""
    seen = [m for p in prices.values() for m in p]
    out: dict[int, dict] = {}
    if not seen:
        return out
    n = len(months)
    for y in range(min(seen) // 12, max(seen) // 12 + 1):
        first = y * 12 + months[0]
        if first + n + (12 - n - (12 - n) // 2) - 1 > last_full:
            continue  # the months after the rush are not over yet
        got = [d for p in prices.values() if (d := dip(p, first, n, moving)) is not None]
        if len(got) >= 3:
            out[y] = {"dip": median(got), "series": len(got)}
    return out


def says_lower(dips: list[float]) -> bool:
    return bool(dips) and fmean(d <= DROP for d in dips) >= 0.6 and median(dips) <= DROP


def test_prices(prices, window_for, length: int, last_full: int, moving: bool = False) -> dict:
    """`window_for(year)` gives the rush months learnt without that year."""
    cache: dict[tuple, dict[int, dict]] = {}

    def dips(months: list[int]) -> dict[int, dict]:
        key = tuple(months)
        if key not in cache:
            cache[key] = dips_by_year(prices, months, last_full, moving)
        return cache[key]

    all_years = sorted({y for s in range(12) for y in dips(run(s, length))})
    each = []
    for y in all_years:
        got = dips(window_for(y))
        if y not in got or not says_lower([v["dip"] for o, v in got.items() if o != y]):
            continue
        each.append({"year": y, "right": got[y]["dip"] <= DROP})
    placed = [v["dip"] <= DROP for s in range(12) for v in dips(run(s, length)).values()]
    n, right = len(each), sum(e["right"] for e in each)
    hit, base = (right / n if n else 0.0), (fmean(placed) if placed else 0.0)
    calm = [e for e in each if e["year"] not in (2020, 2021)]
    return {"years": n, "right": right, "hit": hit, "base": base, "each": each,
            "without2020and2021": {"years": len(calm), "right": sum(e["right"] for e in calm)},
            "pass": n >= 8 and hit >= 0.7 and hit - base >= 0.15}  # fmt: skip


def rank_correlation(a: list[float], b: list[float]) -> tuple[float, float]:
    """Spearman's rho and a one-sided p (large-sample t) for a negative link."""

    def ranks(v: list[float]) -> list[float]:
        count, seen, out = Counter(v), 0, {}
        for x in sorted(count):
            out[x] = seen + (count[x] + 1) / 2
            seen += count[x]
        return [out[x] for x in v]

    ra, rb, n = ranks(a), ranks(b), len(a)
    ma, mb = fmean(ra), fmean(rb)
    top = sum((x - ma) * (y - mb) for x, y in zip(ra, rb, strict=True))
    low = math.sqrt(sum((x - ma) ** 2 for x in ra) * sum((y - mb) ** 2 for y in rb))
    rho = top / low if low else 0.0
    z = rho * math.sqrt(max(n - 2, 1) / max(1 - rho * rho, 1e-9))
    return rho, 0.5 * math.erfc(-z / math.sqrt(2))


def so_far(cells: dict[int, float], start: int, last_full: int) -> dict | None:
    """This crop year to the last complete month against the same months of steady earlier years."""
    this = crop_year(last_full, start)
    offsets = range(last_full - (this * 12 + start - 1) + 1)
    past = counted_years(cells, start, last_full)
    totals = {y: sum(v) for y, v in past.items() if y < this}

    def months_of(year: int) -> list[float]:
        return [cells.get(year * 12 + start - 1 + i, 0) for i in offsets]

    # an earlier year with one of these months missing is no measure of what is usual
    recent = [y for y in sorted(totals) if all(q > FILLER for q in months_of(y))][-3:]
    now_months = months_of(this)
    # a mandi that stopped reporting for a month is not a mandi with less crop
    if len(recent) < 3 or recent[0] < this - 5 or not all(q > FILLER for q in now_months):
        return None
    # without last year there is no telling whether the mandi still writes on the same scale
    if recent[-1] != this - 1:
        return None
    if max(totals[y] for y in recent) > 3 * min(totals[y] for y in recent):
        return None
    before = [sum(months_of(y)) for y in recent]
    usual = median(before)
    # a quiet first month or two of the season says too little about the crop to come
    if usual <= FILLER or usual < 0.15 * median(totals[y] for y in recent):
        return None
    ratio = sum(now_months) / usual
    if not 1 / 3 <= ratio <= 3:
        return None  # more likely a change of unit or half a report than a change of crop
    return {"ratio": ratio, "years": recent, "months": len(offsets),
            "side": "heavier" if ratio >= 1.25 else "lighter" if ratio <= 0.75 else "usual"}  # fmt: skip
