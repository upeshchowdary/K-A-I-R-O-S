# Source ingestion framework (CD-P03-01, C04)

Scope: the shared, source-independent path from an authorized provider read to a published, point-in-time source revision. No live provider is enabled. Concrete adapters (OGD/AGMARKNET, IMD/GFS, DES, Copernicus, reviewed documents) are CD-P03-02..04 and each requires a reviewed `data/manifests/<source_id>.yaml`.

## Contracts

- **Manifest** (`domain/sources/manifest.py`): status `DISABLED | BLOCKED_EXTERNAL | SYNTHETIC_FIXTURE | ENABLED`. `ENABLED` needs `last_verified_at`, egress hosts and no blockers, and cannot name reserved test hosts. `BLOCKED_EXTERNAL` must record a blocker. Synthetic fixtures may only name `.invalid/.test/.example` hosts and run only with `allow_synthetic=True`. The manifest's canonical hash is recorded with every run, and a finished run key cannot be replayed under a changed manifest (`MANIFEST_CHANGED`).
- **Run key**: `(source_id, partition, requested_version)` is unique. Only `FAILED` runs, or `RUNNING` runs whose lease has expired, can be re-claimed (with the attempt incremented). A finished key returns its recorded outcome without fetching again. Corrections require a new `requested_version`.
- **Fetch** (`infrastructure/providers/http.py`): HTTPS only, to manifest hosts on port 443. No userinfo, no redirects, and no ambient proxy or netrc credentials. Connect/read/pool timeouts plus a total deadline that must end before the lease expires. Only transient reads are retried (408/425/429/5xx, timeouts, truncated bodies), with jittered exponential backoff. `Retry-After` is honoured, and the fetch fails fast if the wait would pass the deadline. Errors are typed as `AUTH`, `UNAVAILABLE`, `TIMEOUT`, `RATE_LIMITED`, `CONTENT_REJECTED`, `INVALID_SCHEMA` or `NOT_PERMITTED`. A no-rows result is a successful `NO_DATA`, not an error. Size bounds apply to decoded bytes, so decompression bombs are stopped, and the content type and byte signature are both checked. Error text never contains URLs, keys or payload.
- **Raw snapshot** (`raw_store.py`): content-addressed `<source>/<sha[:2]>/<sha>.raw` under `OBJECT_STORE_ROOT`. Writes use a temp file, fsync and atomic rename, and files are read-only once written. A rewrite must hash to the same digest, and every read is verified. Path components are validated and must stay inside the store root.
- **Batch gates** (`domain/sources/batch.py`, pure):
  - Any column difference (missing, unexpected or duplicate) is schema drift and quarantines the whole partition for review.
  - Rows are rejected with a typed reason: malformed width, missing required value, invalid value, invalid unit, unmapped or ambiguous reviewed alias, conflicting duplicate natural key, publication stamp after fetch (5-minute skew allowed), or a future effective time unless the manifest allows it (forecasts).
  - Identical duplicates collapse into one record.
  - If the rejected fraction is above `max_rejected_fraction`, the partition is quarantined and nothing is published.
  - Blank cells reach normalizers as `None`. Missing values stay `None` with a reason (`BLANK | NOT_REPORTED | SOURCE_CLOSED`), so a missing value can never be stored as zero, while a reported `0` stays `0`.
- **Publish** (`application/ingestion.py`): one transaction on the restricted `farmmargin_ingest` login. Before anything is written, the run's lease token is re-checked (fencing). Then the transaction:
  - records the raw artifact;
  - takes a per-source advisory lock and compares each record's content hash with its latest revision;
  - inserts only changed records as the next revision, with `available_at` set to the publish time;
  - creates a partition `data_version` only when something changed (otherwise the run is `UNCHANGED`);
  - writes the quality report, the quarantine rows and a `PARTITION_PUBLISHED` invalidation event.

  A fetch error, lost lease or quarantine publishes nothing. Conditional GET validators come only from the last run that reached canonical data.

## Market adapter (CD-P03-02)

- **Roles:** a market manifest binds source columns to roles: `state`, `district`, `market`, `commodity`, `market_date` (with a declared `dd/mm/yyyy` or `iso` layout), `min_price`/`max_price`/`modal_price` (`INR/<mass unit>`) and optional `variety`, `grade` and `arrival_quantity` (mass unit). Price and arrival columns are optional at the batch gate so that a documented closure can be represented. `MarketSchema` refuses any other layout.
- **Records:** natural key is `(market_id, crop_id, variety_id|UNSPECIFIED, grade_id|UNSPECIFIED, market_date)`.
  - Prices are exact per kg (quintal ÷ 100) and stored in one canonical number text, so `2350` and `2350.00` are not a revision.
  - Zero or negative prices, or a min/modal/max order violation, are `INVALID_VALUE`.
  - A blank modal on an open day is `MISSING_REQUIRED`. Blank min, max or arrivals are `NOT_REPORTED`, and a reported zero arrival stays `0`.
- **Aliases:** names resolve only through reviewed aliases. A market is scoped by its district, a district by its state, and a variety or grade by its crop. Unknown names are `UNMAPPED_ALIAS` and multi-target names are `AMBIGUOUS_ALIAS`.
- **Closures:** a reviewed `MarketClosure` gives `price_status=SOURCE_CLOSED` with missing reason `SOURCE_CLOSED`. Any price, or a positive arrival, on a closure day contradicts the calendar and is rejected.
- **Partitions:** a partition is one Indian local date. The adapter's `normalizer(key)` rejects other dates as `OUT_OF_PARTITION`. The OGD adapter refuses a response that fills `page_limit`, because it may be truncated, so the run is quarantined. The API key's shape is checked, and the key is never echoed.
- **Freshness:** `market_freshness` is STALE once more than N non-closure local days lack data (initially 2, set from `stale_after_seconds`). The generic quality-report freshness does not yet subtract closures; the capability registry (CD-P03-05) uses `market_freshness`.
- **Projections:** revision `008_market_projections` adds `fm.market_prices_as_of` and `fm.market_arrivals_as_of`. These are typed, point-in-time projections over the published revisions, executable by the app and ingest roles. Prices are mandi-reported values, never a farmer's transaction price.
- **Not built:** e-NAM has no adapter (no authorized API), and AVIO bids/quotes wait for an approved partner adapter. An arrival source with no prices is not supported yet.
- **OGD status:** `data/manifests/ogd_market_prices.yaml` is BLOCKED_EXTERNAL. Schema verified 2026-12-06 for variety-wise resource 35985678-0d79-46b4-9ed6-6f13308a1d24. The opt-in live smoke test passes (17,336 rows/day, no drift, 0 invalid or conflicting rows). The project owner accepted GODL-India on 2026-12-06 for the pilot, subject to dataset conditions and company authorization. Attribution (AGMARKNET / DMI via data.gov.in) is required on every surface that shows these prices. It remains BLOCKED only on the reviewed pilot alias tables. The api.data.gov.in gateway stalls the `python-httpx` default User-Agent (502), so the fetcher's explicit `User-Agent` header is required. Run the live check with `FARMMARGIN_LIVE_OGD=1 uv run python -m pytest tests/live -m live -s`. It is never part of verify and persists nothing.

## Mapping tables and crop catalog (BLK-005 pilot scope)

- **Pilot scope:** confirmed on 2026-12-06. Andhra Pradesh is the initial pilot geography, not a restriction. The product is crop-agnostic: every crop and variety with verified data, every AP district with data, and every verified AP market or APMC is in scope. No business logic is keyed to one crop.
- **Mapping tables:** `data/reference/market_aliases/<state_id>.yaml` is generated by `scripts/build_market_mappings.py` from a harvested public OGD window.
  - **Canonical IDs:** state `IN-AP`, district `IN-AP.<slug>`, market `IN-AP.mkt.<slug>`, crop `<slug>` (with its AGMARKNET code), variety `<crop>.<slug>`, grade `<slug>`.
  - **State-level market IDs:** a market keeps one ID if its district name changes.
  - **Scoping:** a market is scoped by district, a district by state, and a variety or grade by crop.
  - **Flagged entries:** an entry flagged for review (`REVIEW`) never resolves, so its rows are quarantined as unmapped and never guessed.
  - **Reviewer decisions:** these are recorded separately in `data/reference/mapping_review/`, so regeneration is reproducible.
- **Approval gate:** `load_alias_table` refuses any table whose `approval.status` is not `APPROVED`, which needs a named approver and a time. Claude Code performs the AI review and reports problems. The project owner gives the explicit approval, and production still needs AVIO approval.
- **Crop catalog:** `data/reference/crops.yaml` gives each commodity a category and a support level: market prices, non-crop market prices (livestock, fish, wood, processed goods) or REVIEW. Every crop starts with `profile_status: MISSING`. Crop-specific cultivation cycles, costs, yields, units and market behaviour are separate reviewed profiles. Until one exists, features must report the crop as unsupported and never borrow another crop's defaults.
- **State-scoped partitions:** with a configured state, OGD partitions are `YYYY-MM-DD.<state_id>` and the request adds the provider's state filter. Rows from other dates or states are rejected (`OUT_OF_PARTITION`). New states add tables and partitions, not code.

## Database (revision 007_source_ingestion)

Public, non-tenant tables: `source_manifests`, `raw_source_artifacts`, `ingestion_runs`, `source_partitions`, `source_record_revisions`, `source_quality_reports`, `source_quarantine`, `source_events`. A trigger makes each revision the next number, changed in content, and no earlier in `available_at` than the one before. `farmmargin_ingest` has SELECT/INSERT only, plus UPDATE on run state and event delivery; it has no DELETE and no UPDATE on revisions. `farmmargin_app` can SELECT manifests, runs, partitions, revisions and quality reports, but cannot read quarantine rows or raw artifact rows. `fm.source_records_as_of(source, as_of)` returns the latest revision per natural key with `available_at <= as_of`.

Provision `farmmargin_ingest` like the other roles (see `database-foundation.md`). The migration preflight refuses to run if it is privileged or a member of another FarmMargin role.

## Known limits (honest status)

- `source_published_at` is the provider's claim and is stored but not used for as-of filtering. Backfill-for-training policy is P05.
- Each revision's `record` is JSONB of canonical exact-decimal strings. Typed per-domain projections (`market_prices` and the rest) belong to the P03-02..04 adapters.
- The consumer that drains `source_events` and invalidates caches arrives with the first cache/feature user (P03-05/P05). Client-side `requests_per_minute` scheduling is P03-05.
- An adapter bug that raises a non-`ValueError`/`ArithmeticError` leaves the run `RUNNING` until its lease expires, and the run is then re-claimable.
- Raw files written before a failed publish remain as harmless content-addressed orphans.
- The egress allowlist is hostname based. DNS-to-private-address checks are left to the P13 threat model.
- `available_at` is stamped just before commit. The gap until commit is not visible to readers.

## Weather covariates (CD-P03-03)

- **Product classes stay separate.** Historical covariates (`REANALYSIS`, `SATELLITE_ESTIMATE`, `STATION_OBSERVED`), gridded forecasts (`GFS`, `ECMWF_IFS`, `ECMWF_AIFS`, `OPEN_METEO`), disaster alerts (`GDACS`), and KAIROS-derived weather risk advisories are different record types and never stand in for one another. IMD is superseded per ADR-0006; `WeatherRiskAdvisory` always sets `issuer="KAIROS"` and `is_official_government_warning=False`. An advisory is `EXPIRED` from `valid_until`, which is exclusive.
- **P03 projections (`009_p03_projections`) & analytics ETL (`infrastructure/analytics.py`):** Adds read-only point-in-time SQL projections `fm.weather_observations_as_of`, `fm.weather_forecasts_as_of`, `fm.soil_priors_as_of`, `fm.regional_crop_stats_as_of`, `fm.satellite_scenes_as_of`, and `fm.disaster_events_as_of`, plus `fm.source_events` consumption, Polars/PyArrow Parquet export, and DuckDB `available_at <= as_of` queries.
- **Daily values keep their meaning.** Each daily value carries its aggregation (`DAILY_TOTAL|MAX|MIN|MEAN`), its canonical unit and its time convention. NASA POWER days are local-solar-time days: `effective_at` is the LST day start, an exact offset of longitude × 4 min.
- **Fill values and nulls are missing (`NOT_REPORTED`), never zero.** If the provider changes its time standard or fill value, the whole payload is refused. A changed unit rejects the row.
- **Accumulation needs every day.** `accumulate` sums only per-day totals for one point and one variable, and returns `total = None` with the list of missing days if any day in the range is absent.
- **Coarse grid only.** A grid value describes a coarse cell. It is never presented as a field measurement.
