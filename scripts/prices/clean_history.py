"""Clean the pulled AP mandi price history into one table, with every doubtful row marked.

Reads artifacts/ogd_prices/*/d*.json.gz (scripts/prices/pull_history.py; its pages overlap on purpose,
so exact repeats are dropped) and two older reads of the
same feed made by the backend build: day-by-day exports for 2015-07 to 2022-06 and a one-year export.
The day-by-day files check how complete the pull is. Writes artifacts/prices_clean/ap_prices.parquet,
report.json and README.md.

Rules, the same as the site's daily reader (farmmargin.domain.sources) where that reader has one:
- a price must be above zero and min <= modal <= max;
- the same mandi, crop, variety, grade and day with two different prices: none of them is used;
- nothing is corrected, averaged or filled in. A doubtful row stays in the table with its `quality`
  flag, and only `ok` rows are used later;
- market and district names stay exactly as reported. `crop` only groups commodity spellings, it never
  joins one mandi to another.

    python scripts/prices/clean_history.py
"""

import gzip
import json
import sys
from datetime import UTC, date, datetime
from pathlib import Path

import polars as pl

ROOT = Path(__file__).resolve().parents[2]
PULL = ROOT / "artifacts" / "ogd_prices"
OUT = ROOT / "artifacts" / "prices_clean"
# Older reads of the same feed (read only): 2025-12-06 to 2026-12-05 in one file, 2015-07 to 2022-06 as
# one complete file per day.
EXPORT = ROOT.parent / "backend" / "artifacts" / "ogd_ap_365d.csv"
DAYS = ROOT.parent / "backend" / "artifacts" / "ogd_history" / "objects"

# Commodity spellings of one crop. AGMARKNET renamed several over the years. Different goods stay
# apart: fresh and dry chilli, groundnut pods and seed, whole gram and dal.
CROP_OF = {
    "Paddy(Dhan)(Common)": "paddy", "Paddy(Common)": "paddy",
    "Dry Chillies": "chilli-dry", "Chili Red": "chilli-dry", "Green Chilli": "chilli-green",
    "Tomato": "tomato", "Cotton": "cotton", "Maize": "maize", "Groundnut": "groundnut",
    "Ground Nut Seed": "groundnut-seed", "Turmeric": "turmeric", "Onion": "onion",
    "Black Gram (Urd Beans)(Whole)": "black-gram", "Black Gram(Urd Beans)(Whole)": "black-gram",
    "Green Gram (Moong)(Whole)": "green-gram", "Green Gram(Moong)(Whole)": "green-gram",
    "Bengal Gram(Gram)(Whole)": "bengal-gram",
    "Arhar (Tur/Red Gram)(Whole)": "red-gram", "Arhar(Tur/Red Gram)(Whole)": "red-gram",
    "Red gram/Arhar/Tur(whole)": "red-gram", "Red Gram": "red-gram",
    "Banana": "banana", "Mango": "mango", "Lemon": "lemon", "Lime": "lime",
    "Mousambi(Sweet Lime)": "sweet-lime", "Jowar(Sorghum)": "jowar",
    "Bajra(Pearl Millet/Cumbu)": "bajra", "Ragi (Finger Millet)": "ragi",
    "Ragi(Finger Millet)": "ragi", "Sesamum(Sesame,Gingelly,Til)": "sesame",
    "Sunflower": "sunflower", "Sunflower Seed": "sunflower", "Sunflower/Sunflower Seed": "sunflower",
    "Castor Seed": "castor", "Brinjal": "brinjal", "Potato": "potato", "Papaya": "papaya",
    "Coconut": "coconut", "Gur(Jaggery)": "jaggery", "Jaggery": "jaggery",
    "Tamarind Fruit": "tamarind", "Cashewnuts": "cashew", "Rice": "rice",
}  # fmt: skip
RAW = ["Arrival_Date", "District", "Market", "Commodity", "Variety", "Grade",
       "Min_Price", "Max_Price", "Modal_Price"]  # fmt: skip
KEY = ["date", "district", "market_label", "commodity_label", "variety", "grade"]
# A price this far from its crop's usual level that quarter AND from the same mandi's own neighbouring
# reports is taken as a typing or unit slip (per kg for per quintal is 100 times, a lost zero 10).
CROP_FACTOR, OWN_FACTOR = 5.0, 4.0


def load() -> pl.DataFrame:
    frames: list[pl.DataFrame] = []
    for path in sorted(PULL.glob("*/d*.json.gz")):
        with gzip.open(path, "rt", encoding="utf-8") as fh:
            body = json.load(fh)
        columns = {
            c: [None if r.get(c) is None else str(r[c]) for r in body["records"]] for c in RAW
        }
        frames.append(pl.DataFrame(columns, schema=dict.fromkeys(RAW, pl.String))
                      .with_columns(pl.lit(1, pl.Int8).alias("src")))  # fmt: skip
    for path in [EXPORT, *sorted(DAYS.glob("**/*.raw"))]:
        if path.exists() and path.stat().st_size > 200:  # a day with no report is an empty page
            old = pl.read_csv(path, infer_schema_length=0, truncate_ragged_lines=True).select(RAW)
            old = old.filter(pl.col("Commodity").is_in(list(CROP_OF)))
            frames.append(old.with_columns(pl.lit(0, pl.Int8).alias("src")))
    return pl.concat(frames).unique()


def tidy(raw: pl.DataFrame) -> pl.DataFrame:
    text = lambda c: pl.col(c).str.strip_chars().str.replace_all(r"\s+", " ")  # noqa: E731
    price = lambda c: pl.col(c).str.strip_chars().cast(pl.Float64, strict=False)  # noqa: E731
    return raw.select(
        pl.col("Arrival_Date").str.strip_chars().str.to_date("%d/%m/%Y", strict=False).alias("date"),
        text("District").alias("district"), text("Market").alias("market_label"),
        text("Commodity").alias("commodity_label"),
        text("Variety").fill_null("").alias("variety"), text("Grade").fill_null("").alias("grade"),
        price("Min_Price").alias("min"), price("Max_Price").alias("max"),
        price("Modal_Price").alias("modal"), pl.col("src"),
    )  # fmt: skip


def flag(rows: pl.DataFrame) -> pl.DataFrame:
    """Adds `quality`: ok, no_price, order, conflict or unit_suspect. Later rules never hide earlier ones."""
    lo, mid, hi = pl.col("min"), pl.col("modal"), pl.col("max")
    rows = rows.with_columns(
        pl.when(mid.is_null() | (mid <= 0)).then(pl.lit("no_price"))
        .when((lo <= 0).fill_null(False) | (hi <= 0).fill_null(False)
              | (lo > mid).fill_null(False) | (mid > hi).fill_null(False)).then(pl.lit("order"))
        .when(pl.struct("min", "max", "modal").n_unique().over(KEY) > 1).then(pl.lit("conflict"))
        .otherwise(pl.lit("ok")).alias("quality")
    )  # fmt: skip
    good = rows.filter(pl.col("quality") == "ok").sort([*KEY[1:], "date"])
    own = KEY[1:]
    around = [pl.col("modal").shift(k).over(own).alias(f"n{k}") for k in (-3, -2, -1, 1, 2, 3)]
    good = good.with_columns(
        pl.col("modal").median().over("crop", pl.col("date").dt.year(), pl.col("date").dt.quarter())
        .alias("level"), *around,
    )  # fmt: skip
    near = pl.concat_list([f"n{k}" for k in (-3, -2, -1, 1, 2, 3)]).list.drop_nulls().list.median()
    off = lambda ref, f: (pl.col("modal") > ref * f) | (pl.col("modal") < ref / f)  # noqa: E731
    slips = good.filter(off(pl.col("level"), CROP_FACTOR) & off(near, OWN_FACTOR).fill_null(True))
    return (
        rows.join(slips.select(*KEY, pl.lit(True).alias("slip")), on=KEY, how="left")
        .with_columns(pl.when(pl.col("slip").fill_null(False) & (pl.col("quality") == "ok"))
                      .then(pl.lit("unit_suspect")).otherwise(pl.col("quality")).alias("quality"))
        .drop("slip")
    )  # fmt: skip


def completeness(rows: pl.DataFrame) -> list[dict[str, object]]:
    """How many of the day-by-day export's rows the pull also has, for each label pulled so far."""
    span = rows.filter(pl.col("date").is_between(date(2015, 7, 1), date(2022, 6, 30)))
    keys = span.select(*KEY, "src").unique()
    days, pull = keys.filter(pl.col("src") == 0), keys.filter(pl.col("src") == 1).drop("src")
    return (
        days.drop("src").join(pull.with_columns(pl.lit(True).alias("hit")), on=KEY, how="left")
        .filter(pl.col("commodity_label").is_in(rows.filter(pl.col("src") == 1)["commodity_label"].unique().to_list()))
        .group_by("commodity_label").agg(pl.len().alias("in_day_files"), pl.col("hit").sum().alias("also_in_pull"))
        .join(pull.group_by("commodity_label").len("in_pull"), on="commodity_label", how="left")
        .sort("in_day_files", descending=True).to_dicts()
    )  # fmt: skip


def clean() -> tuple[pl.DataFrame, dict[str, object]]:
    raw = load()
    counts: dict[str, object] = {"distinct_rows_per_read": raw.height}
    rows = tidy(raw).with_columns(
        pl.col("commodity_label").replace_strict(CROP_OF, default=None).alias("crop")
    )
    del raw
    today = datetime.now(UTC).date()
    bad_day = (
        pl.col("date").is_null() | (pl.col("date") > today) | (pl.col("date") < date(2000, 1, 1))
    )
    counts["bad_or_future_date_dropped"] = rows.filter(bad_day).height
    rows = rows.filter(~bad_day)
    counts["completeness_2015_07_to_2022_06"] = completeness(rows)
    # The newer pull replaces the December export for the same mandi, crop, variety, grade and day.
    newest = pl.col("src") == pl.col("src").max().over(KEY)
    counts["older_copy_replaced_by_newer_pull"] = rows.filter(~newest).height
    rows = rows.filter(newest).drop("src").unique()
    rows = flag(rows)
    counts["quality"] = dict(rows.group_by("quality").len().sort("quality").iter_rows())
    counts["commodities_without_crop_group"] = (
        rows.filter(pl.col("crop").is_null()).group_by("commodity_label").len().sort("len", descending=True)
        .rows()
    )  # fmt: skip
    summary = PULL / "summary.json"
    pull = json.loads(summary.read_text(encoding="utf-8")) if summary.exists() else {}
    counts["pull"] = {
        k: {**v, "complete": v.get("unique", -1) == v.get("total")} for k, v in pull.items()
    }
    rows = rows.select("date", "district", "market_label", "commodity_label", "crop", "variety", "grade",
                       "min", "max", "modal", "quality").sort("crop", "commodity_label", "market_label",
                                                              "variety", "grade", "date")  # fmt: skip
    return rows, counts


def by_crop(rows: pl.DataFrame) -> list[dict[str, object]]:
    ok = rows.filter((pl.col("quality") == "ok") & pl.col("crop").is_not_null())
    lines = ok.group_by("crop").agg(
        pl.len().alias("rows"), pl.col("date").min().cast(pl.String).alias("first"),
        pl.col("date").max().cast(pl.String).alias("last"),
        pl.struct("district", "market_label").n_unique().alias("mandi_labels"),
        pl.col("date").dt.year().n_unique().alias("years"),
        *[(pl.col("date").dt.year() == y).sum().alias(str(y)) for y in range(2018, 2027)],
    ).sort("rows", descending=True)  # fmt: skip
    return lines.to_dicts()


README = """# Clean AP mandi prices

`ap_prices.parquet`, written by `scripts/prices/clean_history.py` on {when}. Not committed (git-ignored).

Source: AGMARKNET, Directorate of Marketing and Inspection, through data.gov.in, resource
35985678-0d79-46b4-9ed6-6f13308a1d24. Government Open Data License - India. Credit it as
"AGMARKNET / DMI via data.gov.in".

| column | meaning |
|---|---|
| date | market day |
| district, market_label, commodity_label, variety, grade | names exactly as reported that day ("" = none given) |
| crop | our key that groups spellings of one crop; null = not grouped |
| min, max, modal | rupees per quintal as reported |
| quality | `ok`, or why a row must not be used: `no_price`, `order` (not min <= modal <= max), `conflict` (two prices for one mandi, variety, grade and day), `unit_suspect` (far from the crop's level that quarter and from the mandi's own neighbouring reports) |

Use `quality == "ok"`. The feed has no arrival quantities: a row says a price was reported, not how much
came. An old mandi name and a current one are NOT known to be the same place (that mapping is not
approved), so never join them in anything the site serves.

Pull complete: {complete}. Rows: {rows}; ok: {ok}; dates {first} to {last}. Details: `report.json`.
"""


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    rows, counts = clean()
    OUT.mkdir(parents=True, exist_ok=True)
    tmp = OUT / "ap_prices.tmp.parquet"
    rows.write_parquet(tmp, compression="zstd")
    tmp.replace(OUT / "ap_prices.parquet")
    ok = rows.filter(pl.col("quality") == "ok")
    done = "DONE" in (PULL / "pull.log").read_text(encoding="utf-8")
    when = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    report = {"written_at": when, "pull_complete": done, "rows": rows.height, "ok": ok.height,
              **counts, "by_crop": by_crop(rows)}  # fmt: skip
    (OUT / "report.json").write_text(
        json.dumps(report, indent=1, ensure_ascii=False), encoding="utf-8"
    )
    (OUT / "README.md").write_text(README.format(
        when=when, complete="yes" if done else "NO, the download is still running", rows=rows.height,
        ok=ok.height, first=ok["date"].min(), last=ok["date"].max()), encoding="utf-8")  # fmt: skip
    print(
        json.dumps(
            {k: v for k, v in report.items() if k != "by_crop"}, indent=1, ensure_ascii=False
        )[:4000]
    )


if __name__ == "__main__":
    main()
