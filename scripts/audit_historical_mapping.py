"""Read-only mapping dry run over every downloaded historical OGD price record (CD-P03-02).

    uv run python -m scripts.audit_historical_mapping --table NAME=PATH [--table NAME=PATH ...]
        [--out artifacts/ogd_history/mapping_audit/audit.json]

Reads the immutable raw pages named by `artifacts/ogd_history/reviews/**` (it never fetches, never
writes outside `--out`, never loads a table as approved: `require_approved=False` is a dry run).
For each table it resolves every raw row, component by component, state -> district -> market
(on the row's market date) -> commodity -> variety -> grade, and records the FIRST failing
component. Nothing is guessed, merged or defaulted: a row is MAPPED only if every component
resolves to exactly one canonical id.

Reports, per table: total raw rows; mapped, unmapped (by failing component) and ambiguous rows;
raw-label duplicate and conflicting-price rows; coverage by year, reported district, market and
commodity; and the distinct raw labels that fail. Also the calendar accounting of days (a date with
no stored review is NOT counted as covered).
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import sys
from collections import Counter, defaultdict
from collections.abc import Sequence
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from farmmargin.domain.sources.aliases import load_alias_table
from farmmargin.domain.sources.batch import AliasMap, ParsedTable, RowError, evaluate_batch
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.domain.sources.market import MarketNormalizer
from farmmargin.infrastructure.providers.ogd_history import HISTORICAL_HEADER_ALIASES
from farmmargin.infrastructure.providers.raw_store import RawStore

ROOT = Path(__file__).resolve().parents[1]
HIST = ROOT / "artifacts/ogd_history"
COMPONENTS = ("state", "district", "market", "crop", "variety", "grade")
HEADERS = {
    "state": "State", "district": "District", "market": "Market", "commodity": "Commodity",
    "variety": "Variety", "grade": "Grade", "date": "Arrival_Date", "min": "Min_Price",
    "max": "Max_Price", "modal": "Modal_Price",
}  # fmt: skip


def _map_header(name: str) -> str | None:
    key = name.strip().casefold()
    for canon in HEADERS.values():
        if key == canon.casefold():
            return canon
    return HISTORICAL_HEADER_ALIASES.get(key)


def raw_rows(root: Path = HIST) -> tuple[list[dict[str, str]], dict[str, str], list[str]]:
    """Every stored raw row, each with its day; plus per-day review state and days with no review."""
    store = RawStore(root / "objects")
    rows: list[dict[str, str]] = []
    state: dict[str, str] = {}
    empty: list[str] = []
    for path in sorted((root / "reviews").glob("*/*/*.json")):
        review = json.loads(path.read_bytes())
        day = review["date"]
        state[day] = review["state"]
        for page in review.get("pages", []):
            body = store.read(page["object"], page["sha256"])
            reader = csv.reader(io.StringIO(body.decode("utf-8-sig"), newline=""), strict=True)
            try:
                header = [_map_header(c) or c for c in next(reader)]
            except StopIteration:  # an empty page: no header, no rows
                empty.append(day)
                continue
            for cells in reader:
                row = dict(zip(header, cells, strict=True))
                row["_day"] = day
                rows.append(row)
    return rows, state, empty


def _parse_date(text: str) -> date | None:
    try:
        return datetime.strptime(text.strip(), "%d/%m/%Y").date()
    except ValueError:
        return None


class Resolver:
    def __init__(self, aliases: AliasMap) -> None:
        self.aliases = aliases
        self._cache: dict[tuple[str, ...], tuple[str, str] | str] = {}

    def row(self, r: dict[str, str], on: date) -> tuple[str, str]:
        """(outcome, failing component or '') with outcome MAPPED, UNMAPPED or AMBIGUOUS."""
        a = self.aliases
        steps: list[tuple[str, tuple[str, str, str | None]]] = []
        try:
            state = a.resolve("state", r[HEADERS["state"]])
        except RowError as e:
            return _fail(e, "state")
        try:
            district = a.resolve("district", r[HEADERS["district"]], state)
        except RowError as e:
            return _fail(e, "district")
        try:
            a.resolve("market", r[HEADERS["market"]], district, on=on)
        except RowError as e:
            return _fail(e, "market")
        try:
            crop = a.resolve("crop", r[HEADERS["commodity"]])
        except RowError as e:
            return _fail(e, "crop")
        for kind, col in (("variety", "variety"), ("grade", "grade")):
            raw = r.get(HEADERS[col])
            if raw is None or not raw.strip():
                continue  # NOT_REPORTED stays missing, as in the normalizer
            try:
                a.resolve(kind, raw, crop)
            except RowError as e:
                return _fail(e, kind)
        del steps
        return "MAPPED", ""


def _fail(e: RowError, component: str) -> tuple[str, str]:
    return ("AMBIGUOUS" if e.reason == "AMBIGUOUS_ALIAS" else "UNMAPPED"), component


def duplicates(rows: Sequence[dict[str, str]]) -> dict[str, int]:
    """Raw-label natural keys: identical repeats vs repeats with different prices."""
    seen: dict[tuple[str, ...], set[tuple[str, ...]]] = defaultdict(set)
    count: Counter[tuple[str, ...]] = Counter()
    for r in rows:
        key = tuple(
            r.get(HEADERS[k], "").strip().casefold()
            for k in ("state", "district", "market", "commodity", "variety", "grade", "date")
        )
        seen[key].add(tuple(r.get(HEADERS[k], "").strip() for k in ("min", "max", "modal")))
        count[key] += 1
    repeated = [k for k, n in count.items() if n > 1]
    conflicting = [k for k in repeated if len(seen[k]) > 1]
    return {
        "distinct_keys": len(count),
        "repeated_keys": len(repeated),
        "excess_rows": sum(count[k] - 1 for k in repeated),
        "conflicting_keys": len(conflicting),
        "conflicting_rows": sum(count[k] for k in conflicting),
    }


def audit_table(rows: Sequence[dict[str, str]], aliases: AliasMap) -> dict[str, Any]:
    resolver = Resolver(aliases)
    total: Counter[str] = Counter()
    fails: Counter[tuple[str, str]] = Counter()
    by: dict[str, dict[str, Counter[str]]] = {
        d: defaultdict(Counter) for d in ("year", "district", "market", "crop")
    }
    labels: dict[str, Counter[str]] = {c: Counter() for c in COMPONENTS}
    cache: dict[tuple[str, ...], tuple[str, str]] = {}
    for r in rows:
        on = _parse_date(r.get(HEADERS["date"], ""))
        if on is None:
            outcome, comp = "UNMAPPED", "date"
        else:
            key = tuple(r.get(HEADERS[k], "") for k in HEADERS if k not in {"min", "max", "modal"})
            key = (*key, on.isoformat())
            if key not in cache:
                cache[key] = resolver.row(r, on)
            outcome, comp = cache[key]
        total[outcome] += 1
        if comp:
            fails[(outcome, comp)] += 1
            labels[comp if comp != "date" else "state"][
                " | ".join(
                    r.get(HEADERS[k], "")
                    for k in ("district", "market", "commodity")
                    if k in HEADERS
                )
            ] += 0
        year = str(on.year) if on else "?"
        for dim, label in (
            ("year", year),
            ("district", r.get(HEADERS["district"], "").strip()),
            (
                "market",
                f"{r.get(HEADERS['district'], '').strip()} / {r.get(HEADERS['market'], '').strip()}",
            ),
            ("crop", r.get(HEADERS["commodity"], "").strip()),
        ):
            by[dim][label][outcome] += 1
    return {
        "total": sum(total.values()),
        "mapped": total["MAPPED"],
        "unmapped": total["UNMAPPED"],
        "ambiguous": total["AMBIGUOUS"],
        "coverage_pct": round(100 * total["MAPPED"] / max(1, sum(total.values())), 3),
        "failing_component": {f"{o}:{c}": n for (o, c), n in sorted(fails.items())},
        "by": {
            dim: {
                k: {**dict(v), "coverage_pct": round(100 * v["MAPPED"] / sum(v.values()), 2)}
                for k, v in sorted(groups.items())
            }
            for dim, groups in by.items()
        },
    }


def failing_labels(rows: Sequence[dict[str, str]], aliases: AliasMap) -> dict[str, Any]:
    """Distinct raw labels that fail, by component, with row counts (the review worklist)."""
    resolver = Resolver(aliases)
    out: dict[str, Counter[str]] = {
        c: Counter() for c in ("district", "market", "crop", "variety", "grade")
    }
    for r in rows:
        on = _parse_date(r.get(HEADERS["date"], ""))
        if on is None:
            continue
        outcome, comp = resolver.row(r, on)
        if outcome == "MAPPED" or comp not in out:
            continue
        label = (
            f"{r.get(HEADERS['district'], '').strip()} / {r.get(HEADERS['market'], '').strip()}"
            if comp == "market"
            else r.get(HEADERS["commodity" if comp == "crop" else comp], "").strip()
        )
        out[comp][f"{outcome}: {label}"] += 1
    return {c: dict(v.most_common()) for c, v in out.items()}


def calendar_accounting(state: dict[str, str], start: date, end: date) -> dict[str, Any]:
    days = [start + timedelta(n) for n in range((end - start).days + 1)]
    missing = [str(d) for d in days if str(d) not in state]
    return {
        "window": [str(start), str(end)],
        "calendar_days": len(days),
        "days_with_a_stored_review": len(days) - len(missing),
        "days_without_review": missing,
        "review_state_counts": dict(Counter(state.values())),
    }


def _day_rows(
    store: RawStore, review: dict[str, Any], columns: tuple[str, ...], fields: dict[str, str]
) -> tuple[list[tuple[str, ...]], str | None]:
    """The pages of one stored day, parsed exactly as `review_day` parses them."""
    rows: list[tuple[str, ...]] = []
    schema: list[str] | None = None
    for page in review.get("pages", []):
        body = store.read(page["object"], page["sha256"])
        try:
            reader = csv.reader(io.StringIO(body.decode("utf-8-sig"), newline=""), strict=True)
            header = [fields[c.strip().casefold()] for c in next(reader)]
        except (UnicodeError, KeyError, StopIteration, csv.Error):
            return rows, "INVALID_SCHEMA_OR_PAGINATION"
        if schema is not None and schema != header:
            return rows, "INVALID_SCHEMA_OR_PAGINATION"
        schema = header
        for cells in reader:
            item = dict(zip(header, cells, strict=True))
            rows.append(tuple(item.get(c, "") for c in columns))
    return rows, None


def day_level(aliases: AliasMap, root: Path = HIST) -> dict[str, Any]:
    """The real gate: `evaluate_batch` per stored day with the production normalizer (partition,
    price and natural-key checks included). Read-only; nothing is fetched or written."""
    manifest = load_manifest(ROOT / "data/manifests/ogd_market_prices.yaml")
    columns = tuple(f.name for f in manifest.fields)
    fields = {c.casefold(): c for c in columns}
    fields.update({k: v for k, v in HISTORICAL_HEADER_ALIASES.items() if v in columns})
    store = RawStore(root / "objects")
    states: Counter[str] = Counter()
    by_year: dict[str, Counter[str]] = defaultdict(Counter)
    reasons: Counter[str] = Counter()
    accepted = rejected = duplicates = conflicts = 0
    worst: list[tuple[float, str]] = []
    for path in sorted((root / "reviews").glob("*/*/*.json")):
        review = json.loads(path.read_bytes())
        day = date.fromisoformat(review["date"])
        rows, problem = _day_rows(store, review, columns, fields)
        if not rows and problem is None:
            states["NO_ROWS"] += 1
            by_year[str(day.year)]["NO_ROWS"] += 1
            continue
        plan = evaluate_batch(
            manifest,
            ParsedTable(columns=columns, rows=tuple(rows)),
            MarketNormalizer(manifest, aliases, ()).bind(day, "IN-AP"),
            datetime.fromisoformat(review["available_at"]),
        )
        counts = Counter(r.reason for r in plan.rejections)
        state = "REPORTED"
        if problem or plan.status == "QUARANTINED":
            state = (
                "UNMAPPED" if not problem and set(counts) == {"UNMAPPED_ALIAS"} else "QUARANTINED"
            )
        states[state] += 1
        by_year[str(day.year)][state] += 1
        reasons.update(counts)
        accepted += len(plan.records)
        rejected += len(plan.rejections)
        duplicates += plan.duplicates
        conflicts += plan.conflicts
        if rows:
            worst.append((len(plan.rejections) / len(rows), str(day)))
    worst.sort(reverse=True)
    return {
        "days_by_state": dict(states),
        "days_by_year_and_state": {y: dict(c) for y, c in sorted(by_year.items())},
        "rejection_reasons": dict(reasons),
        "accepted_canonical_records": accepted,
        "rejected_rows": rejected,
        "canonical_duplicates_folded": duplicates,
        "canonical_conflicts": conflicts,
        "max_rejected_fraction": str(manifest.max_rejected_fraction),
        "highest_reject_fraction_days": [[round(f, 3), d] for f, d in worst[:5]],
    }


def main(argv: Sequence[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--table", action="append", required=True, metavar="NAME=PATH")
    p.add_argument("--out", type=Path, default=HIST / "mapping_audit/audit.json")
    p.add_argument("--start", default="2015-07-01")
    p.add_argument("--end", default="2022-06-30")
    args = p.parse_args(argv)
    rows, state, empty = raw_rows()
    report: dict[str, Any] = {
        "raw_rows": len(rows),
        "sha256_of_row_stream": hashlib.sha256(
            "\n".join(sorted(f"{r['_day']}|{'|'.join(r.values())}" for r in rows)).encode()
        ).hexdigest(),
        "calendar": {
            **calendar_accounting(
                state, date.fromisoformat(args.start), date.fromisoformat(args.end)
            ),
            "days_whose_page_is_empty": sorted(set(empty)),
            "days_with_rows": len({r["_day"] for r in rows}),
        },
        "duplicates": duplicates(rows),
        "tables": {},
        "failing_labels": {},
    }
    for spec in args.table:
        name, _, path = spec.partition("=")
        aliases = load_alias_table(Path(path), require_approved=False)
        report["tables"][name] = audit_table(rows, aliases)
        report["failing_labels"][name] = failing_labels(rows, aliases)
        report.setdefault("day_level", {})[name] = day_level(aliases)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=1, sort_keys=True, ensure_ascii=False), "utf-8")
    brief = {k: report[k] for k in ("raw_rows", "duplicates")}
    brief["calendar"] = {k: v for k, v in report["calendar"].items() if k != "days_without_review"}
    brief["day_level"] = report["day_level"]
    brief["tables"] = {
        n: {
            k: t[k]
            for k in (
                "total",
                "mapped",
                "unmapped",
                "ambiguous",
                "coverage_pct",
                "failing_component",
            )
        }
        for n, t in report["tables"].items()
    }
    print(json.dumps(brief, indent=1, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
