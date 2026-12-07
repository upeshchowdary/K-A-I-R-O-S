# Scheduled source ingestion (CD-P03-05)

No paid hosting is needed. The ingestion runner is a single-cycle command. A free OS timer starts it, and it exits.

## 1. Restricted login, once per environment (operator)

Create the login for the existing restricted role. The password is never written to code, Git, configuration examples or logs. Type it at the `\password` prompt:

```
psql -h <host> -U <admin> -d <database>
ALTER ROLE farmmargin_ingest LOGIN;
\password farmmargin_ingest
```

Then store the password in one of two places, per OS user, outside the repository:
- **libpq password file:** `%APPDATA%\postgresql\pgpass.conf` on Windows, `~/.pgpass` (mode 0600) elsewhere. Line format: `host:port:database:farmmargin_ingest:<password>`.
- **The scheduler's secret store:** it sets `PGPASSWORD` for the task only.

Set the URL without a password, in `.env` or the task environment:

```
FARMMARGIN_INGEST_DATABASE_URL=postgresql+psycopg://farmmargin_ingest@127.0.0.1:5432/<database>
```

Every ingestion transaction checks that it runs as `farmmargin_ingest`:
- the login is not a superuser;
- it does not bypass row-level security;
- it has no role memberships.

Any other login is refused before any request is made.

## 2. Commands

| Command | What it does |
|---|---|
| `uv run python -m farmmargin.ingest_cli plan` | Offline: which partitions are due, and which locations are quarantined. |
| `uv run python scripts/task.py ingest-weather` | One paced NASA POWER cycle. Exit 0 is success. Exit 3 is DISABLED, stopped or failed. Exit 1 is configuration. |
| `uv run python scripts/task.py ingest-report` | Freshness, gaps, observed lag, failing run keys. |
| `uv run python -m farmmargin.ingest_cli run --limit 5` | A first controlled run. |

## 3. Free schedulers

- **Windows Task Scheduler:** create a daily task, for example at 07:00 IST (01:30 UTC).
  - Action: `uv`.
  - Arguments: `run python scripts/task.py ingest-weather`.
  - Start in: the repository folder.
  - Settings: "Do not start a new instance" if one is running; stop the task if it runs longer than 3 hours.
- **cron:** `30 1 * * * cd /srv/farmmargin && uv run python scripts/task.py ingest-weather >> artifacts/ingest.log 2>&1`

Overlapping cycles are safe. Each partition is leased in `fm.ingestion_runs`, so a second cycle gets `LEASE_HELD`, not a duplicate request.

Logs carry run keys and statuses only. URLs, headers and secrets are never printed.

## 4. Recovery and freshness

**Failures and interruptions:**
- A FAILED or expired run is re-claimed by the next cycle, under the same run key, with the attempt counter incremented.
- A 429, AUTH or NOT_PERMITTED response stops the cycle and lists the partitions not started.
- Finished partitions replay from the ledger without a provider request, so an interrupted cycle simply resumes.

**Revisions:**
- Months that can still change are re-requested daily.
- Late provider values become new revisions with a later `available_at`.
- Point-in-time reads never see them before that time.

**Monitoring:** run `ingest-report` daily and alert on:
- `freshness: STALE`;
- a non-empty `failing` list;
- a series lag above the provider's observed norm.

## 5. Not yet automated

- Source-event invalidation consumer.
- Parquet/DuckDB analytics exports.
- The capability endpoint for source freshness.
- A GFS scheduler wiring.

All of these are tracked in `.agent/tasks/CD-P03-05.md`.
