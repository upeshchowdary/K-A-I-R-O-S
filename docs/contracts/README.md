# API Contracts Snapshot (Stage 01 Bounded P02)

- **Snapshot File:** `docs/contracts/openapi.json`
- **Implemented Routes Only:**
  - `GET /api/v1/health/live`
  - `GET /api/v1/health/ready`
  - `GET /api/v1/capabilities`
- **Explicit Exclusion:** All remaining endpoint groups in `docs/MASTER_SPEC.md` §5.3 (identity, farms, observations, ledger, evidence, weather/geo, predictions, `F02`–`F11`, sync, admin) are **not implemented** in Stage 01 and remain absent from `openapi.json` until Codex implements real schemas, OIDC, consent, and PostgreSQL RLS.
- **Production Docs Policy:** Local OpenAPI/Swagger (`/docs`, `/redoc`, `/openapi.json`) is enabled only in local `demo` mode via `EXPOSE_LOCAL_DOCS=true`; production docs exposure policy remains pending AVIO security review (`P02+`).
