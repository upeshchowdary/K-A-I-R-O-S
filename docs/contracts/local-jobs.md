# Durable local jobs

Revision 005 adds an immutable actor-scoped event journal, lease fencing, and a safe result reference. Existing job rows without an authenticated actor stay private. The supported job verifies that a specific owned consent grant is currently usable and returns its ID. It performs no external action.

Send POST /api/v1/jobs/consent-review with the owner's bearer token, a UUID Idempotency-Key header and a consent_id. The request commits the job, accepted event, audit hash and outbox together. Replaying a key for the same actor and grant returns the existing job. A different grant conflicts. Job state and progress are visible only in the originating tenant and membership. The result reference is withheld after consent expires or is revoked.

GET /api/v1/jobs/{id} returns the status, attempt count and authorized result reference. POST /api/v1/jobs/{id}/cancel cancels queued or running work and fences the old attempt. GET /api/v1/jobs/{id}/events returns a bounded SSE page of committed events. Reconnect with Last-Event-ID to resume. Pages close immediately so clients never hold database transactions while waiting. Terminal jobs emit done. Event ordering and audit records are committed with the transition that produced them.

Run the local process once with `uv run python scripts/task.py worker`. Use the identity settings in local-identity.md and supply the authorized demo owner's short-lived token in FARMMARGIN_JOB_ACCESS_TOKEN through the local environment. Each invocation processes at most one pending delivery within that membership. PostgreSQL remains available when the cache or broker is unavailable. A completed local consent review has no external effects to retry.

Claims use row locking with SKIP LOCKED. Each attempt has a new UUID and a 30-second lease. A timely heartbeat extends it. Completion requires the matching unexpired attempt and fresh consent. Each job permits three attempts. Transient retries wait two and four seconds. Crash recovery reclaims an expired attempt. Cancellation or terminal completion marks the outbox delivery complete. Audit metadata contains IDs, event type, trace and a deterministic hash.

Run `uv run python scripts/task.py scheduler` with FARMMARGIN_SCHEDULE_CONSENT_ID to enqueue an hourly UTC review for that actor and consent. A transaction advisory lock coordinates concurrent schedulers. A durable unique key deduplicates repeated invocations in the same hour. An external timer can invoke individual cycles. The local worker and scheduler require the same verified membership on every cycle. Privileged cross-tenant scheduling and remote broker transport remain outside this local implementation.

Reproduce the real database and HTTP scenarios with `uv run python -m scripts.drill_identity`. It uses a new disposable container, synthetic identities and an explicit local test image, as documented in database-foundation.md.

