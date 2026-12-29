"""Write the small price history the site starts from: frontend/data/forecast/history.json.

Only series that the APPROVED name table (data/reference/market_aliases/IN-AP.yaml) gives a mandi, crop,
variety and grade; only crops the model file serves; only the last 100 days. The running site adds newer
days through the daily reader (frontend/lib/forecast/store.ts).

    PYTHONPATH=src python scripts/prices/build_snapshot.py            # from the clean table
    PYTHONPATH=src python scripts/prices/build_snapshot.py --newer    # add later days with the daily reader

`--newer` asks the source once per missing day, 6 seconds apart. Run it before a deploy, so that a fresh
server does not have to catch up by itself.
"""

import asyncio
import json
import sys
import time
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "src"), str(ROOT), str(ROOT / "scripts" / "prices")]
from farmmargin.domain.sources.aliases import load_alias_table  # noqa: E402

SITE = ROOT / "frontend" / "data" / "forecast"
KEEP = 100
OPEN_DAYS = 2  # mandis report late: the site reads the last days of the snapshot once more
IST = timezone(timedelta(hours=5, minutes=30))
SOURCE = "AGMARKNET / DMI via data.gov.in (Government Open Data License - India)"
Price = tuple[float, float | None, float | None]  # modal, lowest, highest
Table = dict[tuple[str, str, str | None, str | None], dict[int, Price | None]]


def crop_keys(aliases: object) -> dict[str, str]:
    """Approved crop id -> the model's crop."""
    from clean_history import CROP_OF  # needs polars, which the deploy environment does not have

    served = json.loads((SITE / "model.json").read_text(encoding="utf-8"))["crops"]
    out: dict[str, str] = {}
    for label, key in CROP_OF.items():
        if key in served and any(served[key]["cells"]):
            try:
                out[aliases.resolve("crop", label)] = key  # type: ignore[attr-defined]
            except ValueError:
                continue  # an old spelling the approved table does not know
    return out


def put(table: Table, key: tuple, day: int, price: Price) -> None:
    """Two different prices for one series and day: neither is used."""
    seen = table[key]
    seen[day] = price if day not in seen or seen[day] == price else None


def from_table() -> tuple[Table, date, dict[str, str]]:
    import polars as pl

    aliases = load_alias_table(ROOT / "data/reference/market_aliases/IN-AP.yaml")
    crops = crop_keys(aliases)
    rows = pl.scan_parquet(ROOT / "artifacts/prices_clean/ap_prices.parquet").filter(
        pl.col("quality") == "ok"
    )
    end: date = rows.select(pl.col("date").max()).collect().item()
    rows = rows.filter(
        (pl.col("date") > end - timedelta(days=KEEP)) & pl.col("crop").is_not_null()
    ).collect()
    table: Table = defaultdict(dict)
    unknown = 0
    for r in rows.iter_rows(named=True):
        try:
            district = aliases.resolve("district", r["district"], "IN-AP")
            market = aliases.resolve("market", r["market_label"], district)
            crop = aliases.resolve("crop", r["commodity_label"])
            variety = aliases.resolve("variety", r["variety"], crop) if r["variety"] else None
            grade = aliases.resolve("grade", r["grade"], crop) if r["grade"] else None
        except ValueError:
            unknown += 1
            continue
        if crop in crops:
            put(
                table,
                (market, crop, variety, grade),
                r["date"].toordinal(),
                (r["modal"], r["min"], r["max"]),
            )
    print(
        f"{rows.height} rows in the last {KEEP} days, {unknown} with a name the approved table does not know"
    )
    return table, end, crops


def write(table: Table, end: date, crops: dict[str, str]) -> None:
    end = min(end, datetime.now(IST).date() - timedelta(days=1))  # today is not complete yet
    base = end.toordinal() - KEEP + 1
    series: list[list[Any]] = []
    for key in sorted(table, key=str):
        got = sorted(
            (d, p) for d, p in table[key].items() if p is not None and base <= d <= end.toordinal()
        )
        if got:
            _, low, high = got[-1][1]
            series.append([*key, [d - base for d, _ in got], [short(p[0]) for _, p in got],
                           [short(low), short(high)]])  # fmt: skip
    body = {
        "source": SOURCE, "made": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "first": date.fromordinal(base).isoformat(), "last": end.isoformat(),
        "settled": (end - timedelta(days=OPEN_DAYS)).isoformat(),
        "crops": crops, "series": series,
    }  # fmt: skip
    text = json.dumps(body, separators=(",", ":"))
    (SITE / "history.json").write_text(text, encoding="utf-8")
    print(
        f"history.json: {len(series)} series, {sum(len(s[4]) for s in series)} prices, {len(text) / 1e3:.0f} KB, to {end}"
    )


def short(v: float | None) -> float | int | None:
    return v if v is None or v != int(v) else int(v)


def newer() -> tuple[Table, date, dict[str, str]]:
    """The committed snapshot plus every later day the daily reader can give."""
    from scripts.market_report import report

    old = json.loads((SITE / "history.json").read_text(encoding="utf-8"))
    base, end = date.fromisoformat(old["first"]).toordinal(), date.fromisoformat(old["last"])
    table: Table = defaultdict(dict)
    for market, crop, variety, grade, days, modal, last in old["series"]:
        for i, (d, m) in enumerate(zip(days, modal, strict=True)):
            low, high = last if i == len(days) - 1 else (None, None)
            table[market, crop, variety, grade][base + d] = (m, low, high)
    yesterday = datetime.now(IST).date() - timedelta(days=1)
    day = end
    while day < yesterday:
        day += timedelta(days=1)
        for attempt in range(3):
            try:
                got: dict[str, Any] = asyncio.run(report(day))
                break
            except Exception as err:
                # the message can hold the request URL, so only its type is shown
                print(f"{day}: {type(err).__name__}, try {attempt + 1}")
                time.sleep(20)
        else:
            print(f"stopped at {end}: {day} could not be read")
            break
        for r in got["rows"]:
            if r["crop"] in old["crops"]:
                num = [None if r[k] is None else float(r[k]) for k in ("modal", "min", "max")]
                put(
                    table,
                    (r["id"], r["crop"], r["variety"], r["grade"]),
                    day.toordinal(),
                    (num[0], num[1], num[2]),  # type: ignore[arg-type]
                )
        end = day
        print(f"{day}: {len(got['rows'])} prices")
        time.sleep(6)
    return table, end, old["crops"]


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    write(*(newer() if "--newer" in sys.argv else from_table()))
