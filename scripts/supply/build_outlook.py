"""Build frontend/data/supply/outlook.json: when a crop crowds the mandis, and what prices did then.

Method, thresholds and limits: docs/models/f08-supply-outlook.md (fixed before the first run).
Reads artifacts/agmarknet_arrivals/ (scripts/supply/pull_arrivals.py), artifacts/prices_clean/
ap_prices.parquet (scripts/prices/clean_history.py) and scripts/supply/season_signs.json.

    python scripts/supply/build_outlook.py            # writes the file and prints the test results
    python scripts/supply/build_outlook.py --dry      # results only
"""

import json
import re
import sys
from datetime import UTC, date, datetime, timedelta, timezone
from pathlib import Path
from statistics import fmean, median

import polars as pl

sys.path.insert(0, str(Path(__file__).resolve().parent))
import outlook_rules as rules

ROOT = Path(__file__).resolve().parents[2]
ARRIVALS = ROOT / "artifacts" / "agmarknet_arrivals"
PRICES = ROOT / "artifacts" / "prices_clean" / "ap_prices.parquet"
OUT = ROOT / "frontend" / "data" / "supply" / "outlook.json"
IST = timezone(timedelta(hours=5, minutes=30))
MONTHS = {m: i for i, m in enumerate(
    ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"])}  # fmt: skip
# crop: (AGMARKNET commodity id, key in the price table, first month of the crop year,
#        official main harvest months as 0 to 11, or None where there is no single season)
CROPS = {
    "paddy": (2, "paddy", 10, [10, 11]), "cotton": (15, "cotton", 10, [0, 1, 2]),
    "maize": (4, "maize", 10, [2, 3]), "chilli": (113, "chilli-dry", 11, [0, 1, 2]),
    "groundnut": (10, "groundnut", 9, [9, 10]), "turmeric": (35, "turmeric", 1, [0, 1, 2]),
    "blackgram": (8, "black-gram", 10, [1, 2]), "greengram": (9, "green-gram", 10, [1, 2]),
    "bengalgram": (6, "bengal-gram", 1, [1, 2]), "redgram": (45, "red-gram", 11, [11, 0]),
    "tomato": (65, "tomato", 1, None), "onion": (23, "onion", 9, [9, 10]),
    "banana": (19, "banana", 1, None), "mango": (20, "mango", 2, [3, 4, 5]),
}  # fmt: skip


def read_arrivals(commodity: int) -> tuple[dict[str, dict[int, float]], str | None]:
    """Every month cell of every reply; where two replies differ the later fetched one stands."""
    cells: dict[str, dict[int, float]] = {}
    newest = None
    replies = [
        json.loads(p.read_text(encoding="utf-8"))
        for p in (ARRIVALS / str(commodity)).glob("*.json")
    ]
    for reply in sorted(replies, key=lambda r: r["fetched_at"]):
        newest = reply["fetched_at"]
        for row in reply["rows"]:
            for key, qty in row.items():
                hit = re.fullmatch(r"arrivals_([a-z]+)_(\d{4})", key)
                if hit and qty is not None:
                    month = int(hit[2]) * 12 + MONTHS[hit[1]]
                    cells.setdefault(row["market"].strip(), {})[month] = float(qty)
    return cells, newest


def read_prices(crop: str) -> dict[tuple, dict[int, float]]:
    """Month price of each (mandi, variety, grade) exactly as written: 3 or more report days."""
    month = pl.col("date").dt.year().cast(pl.Int32) * 12 + pl.col("date").dt.month() - 1
    table = (
        pl.scan_parquet(PRICES)
        .filter((pl.col("crop") == crop) & (pl.col("quality") == "ok"))
        .group_by("market_label", "variety", "grade", month.alias("month"))
        .agg(pl.col("modal").median().alias("price"), pl.col("date").n_unique().alias("days"))
        .filter(pl.col("days") >= 3)
        .collect()
    )
    out: dict[tuple, dict[int, float]] = {}
    for market, variety, grade, m, price, _ in table.iter_rows():
        out.setdefault((market, variety, grade), {})[m] = price
    return out


def tidy(result: dict) -> dict:
    """Test results as the page needs them, rounded."""
    keep = {k: v for k, v in result.items() if k in ("years", "right", "pass", "each")}
    keep |= {"hit": round(result["hit"], 3), "base": round(result["base"], 3)}
    if "without2020and2021" in result:
        keep["without2020and2021"] = result["without2020and2021"]
    return keep


def heavier_means_lower(arrivals, prices, start, months, last_full, gaps) -> dict:
    """Test C. A mandi's arrivals and prices are matched only where both use the very same name."""
    more, dearer = [], []
    plain = {re.sub(r"\s*APMC$", "", n).strip().lower(): n for n in arrivals}
    by_mandi: dict[str, list[dict[int, float]]] = {}
    for (market, _, _), series in prices.items():
        name = plain.get(re.sub(r"\s*APMC$", "", market).strip().lower())
        if name:
            by_mandi.setdefault(name, []).append(series)
    for name, many in by_mandi.items():
        years = rules.counted_years(arrivals[name], start, last_full, gaps)
        for y in years:
            if y + 1 not in years:
                continue
            a, b = sum(years[y]), sum(years[y + 1])
            qa, qb = (sum(years[k][m] for m in months) for k in (y, y + 1))
            if max(a / b, b / a) > 3 or min(qa, qb) <= 0:
                continue
            # a busy month with no figure would look like a small crop
            if gaps and not all(years[k][m] for k in (y, y + 1) for m in months):
                continue
            changes = []
            for series in many:
                pa, pb = (
                    [series[t] for m in months if (t := absolute(k, m, start)) in series]
                    for k in (y, y + 1)
                )
                if pa and pb:
                    changes.append(fmean(pb) / fmean(pa))
            if changes:
                more.append(qb / qa)
                dearer.append(median(changes))
    if len(more) < 4:
        return {"pairs": len(more), "pass": False, "rho": None, "p": None}
    rho, p = rules.rank_correlation(more, dearer)
    ok = len(more) >= 10 and rho <= -0.4 and p <= 0.05
    return {"pairs": len(more), "rho": round(rho, 2), "p": round(p, 3), "pass": ok}


def absolute(year: int, month: int, start: int) -> int:
    """Calendar month `month` (0 to 11) inside the crop year that began in `year`."""
    return (year if month >= start - 1 else year + 1) * 12 + month


def month_profile(prices, last_full: int) -> list[dict | None]:
    """For the picture: each calendar month's price against the 12 months centred on it."""
    out: list[dict | None] = []
    for m in range(12):
        got = [v["dip"] for v in rules.dips_by_year(prices, [m], last_full).values()]
        got.sort()
        if len(got) < 5:
            out.append(None)
            continue
        q = len(got) / 4
        out.append({"mid": round(median(got), 3), "low": round(got[int(q)], 3),
                    "high": round(got[int(3 * q - 0.001)], 3), "years": len(got)})  # fmt: skip
    return out


def build_crop(crop: str, last_full: int, districts: dict[str, str | None], gaps: set[int]) -> dict:
    commodity, price_key, start, official = CROPS[crop]
    arrivals, fetched = read_arrivals(commodity)
    prices = read_prices(price_key)
    by_year, mandis = rules.shares_by_year(arrivals, start, last_full, gaps)
    a = rules.test_arrivals(by_year)
    months = rules.rush(list(by_year.values())) if a["pass"] else None
    window = months or official
    b = {"years": 0, "right": 0, "hit": 0.0, "base": 0.0, "each": [], "pass": False}
    dips: dict[int, dict] = {}
    later = None  # the check without repeated prices, decided after the first results
    if window:

        def learnt(price_year: int) -> list[int] | None:
            if not a["pass"]:
                return official
            # leave out every crop year that touches this price year
            others = [s for y, s in by_year.items() if y not in (price_year, price_year - 1)]
            return rules.rush(others) or window

        b = rules.test_prices(prices, learnt, len(window), last_full)
        dips = rules.dips_by_year(prices, window, last_full)
        moving = rules.test_prices(prices, learnt, len(window), last_full, moving=True)
        live = [v["dip"] for v in rules.dips_by_year(prices, window, last_full, True).values()]
        later = {"fell": sum(x <= rules.DROP for x in live), "of": len(live),
                 "middle": round(median(live), 3) if live else None, **tidy(moving)}  # fmt: skip
        later.pop("each")
    c = {"pairs": 0, "pass": False, "rho": None, "p": None}
    if window:
        c = heavier_means_lower(arrivals, prices, start, window, last_full, gaps)
        # leaving out unreported months came after the first results: it may end a pass, never make one
        c["pass"] &= heavier_means_lower(arrivals, prices, start, window, last_full, set())["pass"]
    listed = []
    for name, years in sorted(mandis.items(), key=lambda kv: -len(kv[1])):
        now = rules.so_far(arrivals[name], start, last_full)
        listed.append({
            "name": re.sub(r"\s*APMC$", "", name), "district": districts.get(name),
            "years": sorted(years),
            "share": [round(fmean(v[m] for v in years.values()), 3) for m in range(12)],
            "now": now and {**now, "ratio": round(now["ratio"], 2)},
        })  # fmt: skip
    return {
        "cropYearStart": start, "fetchedAt": fetched,
        "rush": months, "official": official,
        "share": [round(fmean(s[m] for s in by_year.values()), 3) for m in range(12)] if by_year else None,
        "shareByYear": {str(y): [round(x, 3) for x in s] for y, s in by_year.items()},
        "priceMonths": window,
        "dips": {str(y): {"dip": round(v["dip"], 3), "series": v["series"]} for y, v in dips.items()},
        "priceByMonth": month_profile(prices, last_full),
        "tests": {"arrivals": tidy(a), "price": tidy(b), "heavierLower": c,
                  "priceWithoutRepeats": later},
        "mandis": listed,
    }  # fmt: skip


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    today = datetime.now(IST).date()
    last_full = today.year * 12 + today.month - 2
    lists = json.loads((ARRIVALS / "filters.json").read_text(encoding="utf-8"))
    names = {d["id"]: d["district_name"] for d in lists["districts"]}
    districts = {m["mkt_name"].strip(): names.get(m["district_id"]) for m in lists["markets"]}
    signs = json.loads((Path(__file__).parent / "season_signs.json").read_text(encoding="utf-8"))
    gaps = rules.site_gaps([read_arrivals(commodity)[0] for commodity, *_ in CROPS.values()])
    print("months the site lost:", [f"{g // 12}-{g % 12 + 1:02d}" for g in sorted(gaps)])
    crops = {}
    for crop, (commodity, *_) in CROPS.items():
        done = len(list((ARRIVALS / str(commodity)).glob("*.json")))
        if done < 100:
            print(f"{crop}: only {done} arrival replies so far, left out")
            continue
        got = crops[crop] = build_crop(crop, last_full, districts, gaps)
        a, b, c = (got["tests"][k] for k in ("arrivals", "price", "heavierLower"))
        print(
            f"{crop:10} mandis {len(got['mandis']):2} rush {got['rush']} | arrivals "
            f"{a['right']}/{a['years']} base {a['base']:.2f} {'PASS' if a['pass'] else 'fail'} | price "
            f"{b['right']}/{b['years']} base {b['base']:.2f} {'PASS' if b['pass'] else 'fail'} "
            f"median {median(v['dip'] for v in got['dips'].values()) if got['dips'] else None} "
            f"of {len(got['dips'])} | without repeats {got['tests']['priceWithoutRepeats']} | C {c} | now {[(m['name'], m['now']['ratio']) for m in got['mandis'] if m['now']]}"
        )
    data = {
        "builtAt": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "lastFullMonth": date(last_full // 12, last_full % 12 + 1, 1).strftime("%Y-%m"),
        "signs": signs, "crops": crops,
    }  # fmt: skip
    if "--dry" not in sys.argv:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        OUT.write_text(text + "\n", encoding="utf-8")
        print(f"{OUT.relative_to(ROOT)}: {len(text) // 1024} KB")


if __name__ == "__main__":
    main()
