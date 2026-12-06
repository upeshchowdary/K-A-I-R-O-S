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
