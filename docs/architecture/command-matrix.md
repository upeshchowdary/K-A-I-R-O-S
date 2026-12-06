# Command Matrix (AG03)

On POSIX/WSL2/Make hosts use `make <target>`. On Windows hosts without GNU `make`, use `uv run python scripts/task.py <target>` (identical behavior).

## Implemented Foundation Commands

| Target | Implementation | Behavior |
|---|---|---|
| `doctor` | `scripts/doctor.py --profile local` | Redacted host/tool check; exits nonzero if required profile prereq missing |
| `setup` | `uv sync --locked` | Syncs locked Python 3.12 virtualenv from `uv.lock` |
| `infra-up` | `docker compose up -d db cache` | Starts local DB & Valkey; exits nonzero if Docker daemon unavailable |
| `lint` | `ruff format --check`, `ruff check`, `mypy` | Enforces formatting, lint, and strict type checks |
| `test` | `pytest -m "unit or property"` | Runs deterministic unit and Hypothesis property tests |
| `test-integration` | `pytest -m "db or integration"` | Runs isolated DB/cache/app checks; exits nonzero if DB/Valkey unavailable |
| `migrate` | Alembic via migration owner | Upgrade fm schema to head (see database-foundation.md) |
| `seed-demo` | Local provisioning connection | Verify or create the synthetic demo fixture idempotently |
| `worker` | Local authenticated PostgreSQL worker | Claim and finish one due consent-review job |
| `scheduler` | Local authenticated PostgreSQL scheduler | Deduplicate a consent-review job per UTC hour |
| `audit` | `gitleaks`, `pip-audit`, `trivy` | Scans secrets/deps; exits nonzero on findings or missing `trivy` scanner |
| `verify` | `lint` + `test` + `check_requirements` + `test-integration` + `audit` | Distinguishes unit/static pass from blocked integration/audit; no false green |
| `api` | `uvicorn farmmargin.main:create_app --factory` | Runs local API after AG08; exits nonzero (`2`) if P01 gate not yet passed |

## Pending Commands (Reserved for Codex `P02+`)

Invoking these returns exit code `2` (`NOT_IMPLEMENTED`) — never a silent success:

| Target | Master Ref | Owner | Reason Deferred |
|---|---|---|---|
| `eval` | §4.2, P05/P08 | Codex | Requires gold datasets & ML/RAG models |
| `bench` | §4.2, P11/P12 | Codex | Requires workload endpoints & profiling baselines |
