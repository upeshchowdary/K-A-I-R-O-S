"""Offline historical review partitions. Raw inputs and completed reviews are immutable."""

import csv
import hashlib
import io
import json
import os
import random
import tempfile
import time
from collections import Counter
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx

from farmmargin.domain.sources.batch import AliasMap, ParsedTable, RawPayload, evaluate_batch
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.domain.sources.market import MarketNormalizer
from farmmargin.infrastructure.providers.raw_store import RawStore

RESOURCE = "35985678-0d79-46b4-9ed6-6f13308a1d24"
URL = f"https://api.data.gov.in/resource/{RESOURCE}"
START = date(2014, 6, 2)
END = date(2025, 12, 31)

# Reviewed legacy/historical AGMARKNET/OGD CSV column header variants mapped to canonical manifest names.
HISTORICAL_HEADER_ALIASES: dict[str, str] = {
    "arrival date": "Arrival_Date",
    "arrival_date": "Arrival_Date",
    "price date": "Arrival_Date",
    "commodity": "Commodity",
    "commodity name": "Commodity",
    "commodity_code": "Commodity_Code",
    "commodity code": "Commodity_Code",
    "district": "District",
    "district name": "District",
    "grade": "Grade",
    "market": "Market",
    "market name": "Market",
    "max_price": "Max_Price",
    "max price": "Max_Price",
    "max_x0020_price": "Max_Price",
    "min_price": "Min_Price",
    "min price": "Min_Price",
    "min_x0020_price": "Min_Price",
    "modal_price": "Modal_Price",
    "modal price": "Modal_Price",
    "modal_x0020_price": "Modal_Price",
    "state": "State",
    "state name": "State",
    "variety": "Variety",
}


class SourceUnavailable(Exception):
    """A retryable partition gap or provider access failure, without credentials."""


class OgdPages:
    """One provider token, replenished every second. Apply the same limit on retries."""

    def __init__(self, client: httpx.Client, key: str, limit: int = 500) -> None:
        if not key or not 1 <= limit <= 10000:
            raise ValueError("OGD credential and positive bounded page size required")
        self.client, self.key, self.limit = client, key, limit
        self.next_request = 0.0

    def __call__(self, day: date, offset: int) -> bytes:
        params = {
            "api-key": self.key,
            "limit": str(self.limit),
            "offset": str(offset),
            "format": "csv",
            "filters[State]": "Andhra Pradesh",
            "filters[Arrival_Date]": day.strftime("%d/%m/%Y"),
        }
        reason = "UNAVAILABLE"
        for attempt in range(3):
            time.sleep(max(0.0, self.next_request - time.monotonic()))
            self.next_request = time.monotonic() + 1.0
            try:
                with self.client.stream("GET", URL, params=params) as response:
                    reason = f"HTTP_{response.status_code}"
                    if response.status_code == 200:
                        if "csv" not in response.headers.get("content-type", "").lower():
                            raise SourceUnavailable("UNEXPECTED_CONTENT_TYPE")
                        body = bytearray()
                        for chunk in response.iter_bytes():
                            body.extend(chunk)
                            if len(body) > 8 * 1024 * 1024:
                                raise SourceUnavailable("PAGE_LIMIT_EXCEEDED")
                        return bytes(body)
                    if response.status_code not in (408, 429, 500, 502, 503, 504):
                        raise SourceUnavailable(reason)
                    if response.headers.get("Retry-After"):
                        delay = response.headers["Retry-After"]
                        if not delay.isdigit() or int(delay) > 60:
                            raise SourceUnavailable("PROVIDER_REQUESTED_DEFERRAL")
                        self.next_request = max(self.next_request, time.monotonic() + int(delay))
            except httpx.TransportError as exc:
                reason = type(exc).__name__
            if attempt < 2:
                time.sleep(random.uniform(0, 2**attempt))
        raise SourceUnavailable(reason)


def save_review(path: Path, value: dict[str, Any]) -> None:
    """Atomic publish, including when two workers finish the same immutable review."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        temp_path = Path(temp.name)
    try:
        temp_path.write_text(json.dumps(value, ensure_ascii=False, sort_keys=True), encoding="utf8")
        try:
            os.link(temp_path, path)
        except FileExistsError:
            return
        except PermissionError:
            if path.exists():
                return
            os.replace(temp_path, path)
    finally:
        temp_path.unlink(missing_ok=True)


def review_day(
    root: Path,
    day: date,
    manifest: SourceManifest,
    aliases: AliasMap,
    alias_hash: str,
    fetch: Callable[[date, int], bytes],
    *,
    limit: int = 500,
) -> dict[str, Any]:
    """Stage daily normalized facts for reconciliation, without writing production tables."""
    if not START <= day <= END or limit < 1 or manifest.source_id != "ogd_market_prices":
        raise ValueError("Invalid historical partition")
    if manifest.status != "ENABLED" or "api.data.gov.in" not in manifest.egress_hosts:
        raise ValueError("OGD source must be enabled for historical retrieval")
    scope = root / "reviews" / manifest.sha256 / alias_hash
    dest = scope / f"{day}.json"
    store = RawStore(root / "objects")
    if dest.exists():
        old = json.loads(dest.read_bytes())
        for page in old["pages"]:
            store.read(page["object"], page["sha256"])
        return dict(old)
    columns = tuple(f.name for f in manifest.fields)
    fields = {c.casefold(): c for c in columns}
    fields.update({k: v for k, v in HISTORICAL_HEADER_ALIASES.items() if v in columns})
    optional = {f.name for f in manifest.fields if not f.required}
    rows: list[tuple[str, ...]] = []
    pages: list[dict[str, Any]] = []
    seen: set[str] = set()
    reason = None
    schema = None
    while len(pages) < 100:
        offset = len(rows)
        try:
            body = fetch(day, offset)
        except SourceUnavailable as exc:
            result = {
                "date": str(day),
                "state": "SOURCE_UNAVAILABLE",
                "reason": str(exc),
                "pages": pages,
                "resource": RESOURCE,
            }
            save_review(root / "attempts" / str(day) / f"{time.time_ns()}.json", result)
            return result
        observed = datetime.now(UTC)
        digest = hashlib.sha256(body).hexdigest()
        obj = store.put(
            manifest.source_id,
            RawPayload(
                outcome="CONTENT",
                content=body,
                sha256=digest,
                media_type="text/csv",
                fetched_at=observed,
            ),
        )
        pages.append(
            {
                "offset": offset,
                "object": obj,
                "sha256": digest,
                "first_observed_at": observed.isoformat(),
            }
        )
        try:
            reader = csv.reader(io.StringIO(body.decode("utf-8-sig"), newline=""), strict=True)
            header = [fields[c.strip().casefold()] for c in next(reader)]
            if (
                not header
                or len(header) != len(set(header))
                or set(columns) - set(header) - optional
                or (schema is not None and schema != header)
            ):
                raise ValueError("Invalid page schema")
            schema = header
            page_rows = []
            for row in reader:
                item = dict(zip(header, row, strict=True))
                page_rows.append(tuple(item.get(c, "") for c in columns))
            if len(page_rows) > limit or (page_rows and digest in seen):
                raise ValueError("Invalid or repeated page")
        except (UnicodeError, KeyError, ValueError, StopIteration, csv.Error):
            reason = "INVALID_SCHEMA_OR_PAGINATION"
            break
        seen.add(digest)
        rows.extend(page_rows)
        if len(page_rows) < limit:
            break
    else:
        reason = "PAGE_CAP"
    plan = evaluate_batch(
        manifest,
        ParsedTable(columns=columns, rows=tuple(rows)),
        MarketNormalizer(manifest, aliases, ()).bind(day, "IN-AP"),
        observed,
    )
    counts = Counter(r.reason for r in plan.rejections)
    state = "REPORTED"
    if reason or plan.status == "QUARANTINED":
        state = "UNMAPPED" if not reason and set(counts) == {"UNMAPPED_ALIAS"} else "QUARANTINED"
    elif not rows:
        state = "NOT_REPORTED"
    outcome: dict[str, Any] = {
        "date": str(day),
        "state": state,
        "reason": reason or plan.reason,
        "resource": RESOURCE,
        "scope": "Andhra Pradesh",
        "alias_sha256": alias_hash,
        "pages": pages,
        "raw_rows": len(rows),
        "duplicates": plan.duplicates,
        "conflicts": plan.conflicts,
        "rejections": dict(counts),
        "available_at": observed.isoformat(),
        "available_at_evidence": "OBSERVED_INGESTION",
        "coverage_proof": "COMPLETE_FILTERED_CSV_PAGINATION" if not reason else None,
        "facts": [r.model_dump(mode="json") for r in plan.records] if state == "REPORTED" else [],
        "rejected": [r.model_dump(mode="json") for r in plan.rejections],
    }
    save_review(dest, outcome)
    return dict(json.loads(dest.read_bytes()))


def build_historical_coverage_report(
    root: Path,
    manifest: SourceManifest,
    alias_hash: str,
    *,
    start: date = START,
    end: date = END,
    cached_csv: Path | None = None,
    aliases: AliasMap | None = None,
) -> dict[str, Any]:
    """Summarize exact 6-state historical coverage (no interpolation, fail-closed NOT_REPORTED)."""
    scope = root / "reviews" / manifest.sha256 / alias_hash
    attempts_root = root / "attempts"
    state_counts: Counter[str] = Counter()
    by_year: dict[str, Counter[str]] = {}
    by_district: dict[str, Counter[str]] = {}
    by_market: dict[str, Counter[str]] = {}
    by_commodity: dict[str, Counter[str]] = {}
    duplicates_total = 0
    conflicts_total = 0
    rejected_total = 0

    def bump(bucket: dict[str, Counter[str]], key: str, state: str, count: int = 1) -> None:
        bucket.setdefault(key, Counter())[state] += count

    cur = start
    while cur <= end:
        yr = str(cur.year)
        dest = scope / f"{cur}.json"
        if dest.exists():
            doc = json.loads(dest.read_bytes())
            st = doc["state"]
            if st == "NOT_REPORTED" and (
                doc.get("coverage_proof") != "COMPLETE_FILTERED_CSV_PAGINATION"
                or doc.get("raw_rows", 0) != 0
            ):
                st = "QUARANTINED"
            state_counts[st] += 1
            bump(by_year, yr, st)
            duplicates_total += int(doc.get("duplicates", 0))
            conflicts_total += int(doc.get("conflicts", 0))
            rejected_total += sum(int(v) for v in doc.get("rejections", {}).values())
            for fact in doc.get("facts", []):
                vals = dict(fact.get("values", ()))
                rep = dict(fact.get("reported", ()))
                bump(by_district, rep.get("district", "UNKNOWN"), "REPORTED")
                bump(by_market, vals.get("market_id", "UNKNOWN"), "REPORTED")
                bump(by_commodity, vals.get("crop_id", "UNKNOWN"), "REPORTED")
        else:
            att_dir = attempts_root / str(cur)
            if att_dir.exists() and any(att_dir.glob("*.json")):
                state_counts["SOURCE_UNAVAILABLE"] += 1
                bump(by_year, yr, "SOURCE_UNAVAILABLE")
            else:
                state_counts["NOT_FETCHED"] += 1
                bump(by_year, yr, "NOT_FETCHED")
        cur += timedelta(days=1)

    cached_summary: dict[str, Any] = {"present": False, "rows_in_window": 0}
    if cached_csv is not None and cached_csv.exists():
        in_win = 0
        win_dups = 0
        seen_keys: set[tuple[str, ...]] = set()
        win_dists: Counter[str] = Counter()
        win_crops: Counter[str] = Counter()
        with cached_csv.open(encoding="utf-8", newline="") as fh:
            for row_num, rec in enumerate(csv.DictReader(fh), start=1):
                parts = rec["Arrival_Date"].split("/")
                if len(parts) != 3:
                    continue
                d = date(int(parts[2]), int(parts[1]), int(parts[0]))
                if not (start <= d <= end):
                    continue
                in_win += 1
                nk = (
                    rec["District"],
                    rec["Market"],
                    rec["Commodity"],
                    rec["Variety"],
                    rec["Grade"],
                    rec["Arrival_Date"],
                )
                if nk in seen_keys:
                    win_dups += 1
                else:
                    seen_keys.add(nk)
                win_dists[rec["District"]] += 1
                win_crops[rec["Commodity"]] += 1
                if aliases is not None:
                    norm = MarketNormalizer(manifest, aliases, ())
                    norm(rec, row_num)
        cached_summary = {
            "present": True,
            "path": str(cached_csv),
            "rows_in_window": in_win,
            "duplicates_in_window": win_dups,
            "districts": dict(win_dists),
            "commodities_count": len(win_crops),
        }

    return {
        "window": {"start": str(start), "end": str(end), "total_days": (end - start).days + 1},
        "day_states": dict(sorted(state_counts.items())),
        "by_year": {y: dict(sorted(c.items())) for y, c in sorted(by_year.items())},
        "by_district": {k: dict(c) for k, c in sorted(by_district.items())},
        "by_market": {k: dict(c) for k, c in sorted(by_market.items())},
        "by_commodity": {k: dict(c) for k, c in sorted(by_commodity.items())},
        "quality": {
            "duplicates": duplicates_total,
            "conflicts": conflicts_total,
            "rejected_rows": rejected_total,
        },
        "cached_ap_harvest_in_window": cached_summary,
        "reconciliation_policy": "APPEND_ONLY_NON_OVERWRITE: historical review outputs stage separately from production; conflicting production records are preserved unless explicitly reconciled by signed policy.",
    }
