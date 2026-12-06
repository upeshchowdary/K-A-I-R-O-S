# Local identity and purpose consent

Revision 004 enables identity lookup and consent operations on the existing tenant schema. Run the migration with the owner account, then provision a synthetic user, tenant membership and explicit farm-owner mapping through the trusted administration path. The API database login must be farmmargin_app with no extra memberships.

For local or test demo mode, set OIDC_ISSUER, OIDC_AUDIENCE and OIDC_JWKS_FILE. The last setting points to a trusted, operator-managed public JWKS file. Keep the signing key outside FarmMargin. Replace the public file atomically to rotate keys. Each request reads the current file with a size limit and reuses parsed keys only for identical bytes. FarmMargin performs no token-driven key discovery. Startup continues to reject pilot and production.

Send a bearer access token signed with RS256, a matching kid, type at+jwt, and required iss, aud, sub, iat, exp, tenant_id and membership_id claims. FarmMargin verifies the signature and time claims, then resolves issuer, subject, tenant, membership and role in PostgreSQL. Token role claims confer no permissions. Use the service on loopback in demo mode. Browser clients send explicit Authorization headers. No cookie session or cross-origin credential support is configured. Live deployment requires approved TLS, issuer, audience, claim mapping and key provisioning.

- GET /api/v1/me returns the authenticated membership, tenant and role. Admin self-reads generate audit records.
- POST /api/v1/consents accepts farm_id, purpose, fields, version 1 and a future expires_at. Only a farmer with an explicit ownership mapping can grant. The synthetic demo taxonomy permits area/crop for farm_records and area/crop/expenses/sales for margin_analysis.
- POST /api/v1/consents/{id}/revoke stamps the revocation time once. A retry returns the same record. Other members cannot enumerate a grant through this route.

Grant and revoke write append-only audit metadata in the same transaction. The processing guard checks the precise grant ID, owner, farm, purpose, requested fields, version, expiry and revocation against PostgreSQL. Its row lock serializes authorized local work with revocation. Consumers must call it before reading derived data and again at worker dispatch. The local consent-review worker checks grant validity again at completion. An unconfigured verifier returns 503. Bad credentials return 401 and unauthorized scopes return 403 or a resource-hiding 404.

Run the complete synthetic drill with `uv run python -m scripts.drill_identity` after building the local image documented in database-foundation.md. It creates and removes a dedicated loopback PostgreSQL container and generates transient signing material. For Windows async PostgreSQL use the selector loop documented in the database contract. Live-provider verification and AVIO approval of purposes remain external gates.

