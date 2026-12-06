# PostgreSQL foundation

Run migrations against a dedicated PostgreSQL database with PostGIS and vector installed in public. Use separate credentials for the deployment migration job and the application pool. In a fresh database, provision these roles and schema as the database administrator. Provision login authentication through the deployment secret manager.

```sql
CREATE ROLE farmmargin_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE farmmargin_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE farmmargin_ingest LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE SCHEMA fm AUTHORIZATION farmmargin_owner;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS vector;
```

Keep both roles free of additional memberships and keep database ownership separate. Supply FARMMARGIN_MIGRATION_DATABASE_URL to the migration job, then run `uv run python scripts/task.py migrate`. Runtime connections use the restricted farmmargin_app login. Host-based credentials are never printed. The migration checks the active owner, application privileges and both extensions. It acquires a transaction-scoped advisory lock before upgrading to head. Alembic records the revision in fm.alembic_version. Both revisions run inside the caller's transaction.

Revision 001 creates tenants, farms and fields. Revision 002 adds issuer/subject identities, memberships, consent records, public source versions, field geometry versions, seasons, farm events, ledger entries, jobs, outbox records, artifacts, evidence and audit events. Tenant-owned references use composite foreign keys. The restricted role has no UPDATE or DELETE grant on history tables and no grants to change membership, consent or published-source records. Accounts, individual farm permissions and purpose consent require application checks in CD-P02-03. Worker transitions and storage operations require later scoped write policies.

Use tenant_transaction only with a tenant UUID resolved after authentication. Transaction-local context disappears on commit and rollback. Missing context denies tenant access. The scope setting is a trusted application input. A database login with arbitrary SQL is outside this boundary.

Before a persistent upgrade, take a PostgreSQL backup and record the starting revision. A failed upgrade rolls back transactional DDL. For an already committed revision, restore the backup into a fresh database, verify revision, extension functions, tenant counts and application smoke tests there, and switch only after operator review. Downgrade deliberately refuses destructive table drops. Automated tests exercise fresh migration, replay, failed writes and transaction rollback. A production restore drill remains pending.

Later migrations own farmer profiles, per-farm membership assignments, reviewed crop/variety catalogs, snapshots and observations, source partitions and market/weather datasets, invoices and allocation detail, feature-specific action and outcome tables, retrieval indexes and model registries. Track each in its owning P02–P10 task with real database tests. No data is seeded by these migrations.


On Windows, async psycopg callers must run on a selector event loop. The real pool test exercises this with Python 3.12 asyncio.Runner. The session helper verifies the exact application login and rejects privileged roles or additional memberships. The locked SQLAlchemy asyncio extra provides greenlet.

Revision 003 records one explicit member as farm owner through tenant-bound foreign keys. Existing farms have no owner mapping until an authorized workflow establishes one. Ownership checks must deny access when that mapping is absent. The runtime login has SELECT access only on owner mappings. Identity and consent services will enforce individual farm access.

Local recovery drill: build the image with `docker build -t farmmargin/postgres-audit-check:local infra/docker/postgres`, then run `uv run python scripts/drill_schema_restore.py`. The drill uses only its own container, synthetic records and a random loopback port. It backs up populated revision 002, upgrades to 003, restores the backup to a second database and checks revision, records, RLS and extension functions.

Revision 007 adds public source-ingestion tables written only by the restricted farmmargin_ingest login (worker role, no memberships). The migration preflight now also verifies that role. See source-ingestion.md.
