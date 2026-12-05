# Local Infrastructure Notes (AG04)

- **PostgreSQL + PostGIS + pgvector:** Built from pinned `postgres:16.16-bookworm@sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37` installing `postgresql-16-postgis-3` and `postgresql-16-pgvector` via the PGDG Debian Bookworm repository.
- **Valkey:** Pinned `valkey/valkey:9.2.1-alpine3.24@sha256:89a978dab433c98ba6dfcd06cb94a8adb57ccc465306d35e4e03bd3ce5083b66`.
- **Network & Credentials:** Host ports bind strictly to `127.0.0.1`. Credentials must be supplied in local ignored `.env` (never committed).
- **Test Isolation:** `compose.test.yaml` uses a separate project name (`farmmargin-test`), separate ports (`127.0.0.1:15433` / `127.0.0.1:6380`), separate DB (`farmmargin_test`), and a dedicated `pgdata_test` volume so tests never touch dev state. Do **not** run `docker compose down -v` against dev volumes.
- **Boundary:** Container readiness proves service & extension availability only — not domain schemas, migrations, or tenant RLS (reserved for Codex `P02`).
