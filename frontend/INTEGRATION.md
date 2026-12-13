# KAIROS frontend: backend integration status (audited 2026-12-13)

Status words: **CONNECTED** = the page calls the API and renders its answer; **DEMO** = illustrative fixtures from
`lib/demo/*` through `lib/data` (labelled `demoOnly`); **BLOCKED** = an endpoint exists but cannot be used yet.
Backend contract: `docs/contracts/openapi.json` on `feat/farmmargin-backend`. Only `health/*`, `capabilities`,
`sources/coverage` and `sources/manifests` are open; every other route needs a bearer token.

## Transport (this change)
* The browser calls the validated API origin directly (`lib/api/client.ts`); the old same-origin proxy
  `app/api/backend` was removed (it forwarded no credentials and wrapped every failure as a success envelope).
* `NEXT_PUBLIC_API_BASE_URL` is validated by `lib/api/origin.ts` at build time (`next.config.ts` fails the build on a
  bad value) and again at run time. Production CSP `connect-src` = `'self' data: blob:` plus that one origin. Not set
  = same-origin only, the client reports `not_configured`, no network call, no guessed host. Development falls back to
  `http://127.0.0.1:8000` (backend needs `CORS_ALLOWED_ORIGINS=http://localhost:3100`).
* Client: typed results with explicit `state` (ok / not_configured / unavailable / unauthorized / error), 10 s timeout,
  caller cancellation, `X-Request-ID`, GET retries (2) and POST retries only with an `Idempotency-Key`, no cookies,
  bearer from an in-memory provider (`setAccessTokenProvider`; nothing stored, nothing in `NEXT_PUBLIC`).
* Connected mode never substitutes samples after a failure: `/app/system` no longer fabricates evidence descriptors and
  no longer records a consent or job locally when the API refused it.

## Page by page
| Feature | Pages | Data source today | Backend endpoint | Backend ready | Auth | Status | Blocker |
| --- | --- | --- | --- | --- | --- | --- | --- |
| System | `/app/system`, header dot | API | health/live, health/ready, capabilities, me, consents, jobs, evidence | yes | me/consents/jobs/evidence: yes | **CONNECTED** (health, capabilities); rest returns `unauthorized` | no identity provider |
| F01 twin | `/app/farm`, fields, seasons, tasks | DEMO | `GET farms/{id}/snapshot`, `GET seasons/{id}/schedule`, `POST farms/{id}/events`, `POST stock-counts` | yes, DB-backed | yes | DEMO | identity, tenant data, no field-list endpoint |
| F01 weather | `/app/farm/weather` | live same-origin `/api/weather` | none (separate provider) | n/a | none | **LIVE (not backend)** | none |
| F01 maps | `/app/maps` | static regional snapshots (NOAA, Sentinel, roads) refreshed by script | none | n/a | none | **LIVE (not backend)** | other session owns the refresh script |
| F02 scenarios | `/app/farm/scenarios*` | DEMO | `POST farms/{id}/scenario-runs`, `GET scenario-runs/{id}` | yes | yes | DEMO | identity |
| F03 inputs | `/app/inputs/*` | DEMO | purchase-checks, quotes, compare, price-reviews, media, ocr-drafts, input-plans | yes | yes | DEMO | identity; OCR needs engine |
| F04 markets | `/app/markets*` | DEMO | `POST farms/{id}/sale-options` only; no price-series endpoint | partial | yes | DEMO | no read endpoint for mandi prices |
| F05 | none | none | none (not started) | no | n/a | n/a | not built |
| F06 knowledge | `/app/knowledge*` | DEMO | none | no | n/a | DEMO | not built |
| F07 money | `/app/money/*` | DEMO + local ledger | `GET seasons/{id}/margin`, `GET seasons/{id}/cashflow`, `POST farms/{id}/events` | yes | yes | DEMO | identity; attribution/outcomes have no endpoint |
| F08 supply | `/app/markets/supply`, `/harvest` | DEMO | none exposed (research scripts only; evaluated 0 cells) | no | n/a | DEMO | alias approval, crop catalog, harvest windows |
| F09 ask | `/app/ask` | scripted DEMO | none (P08 orchestrator has no HTTP route) | no | n/a | DEMO | composition root, skills, model |
| F10 actions | `/app/actions*` | DEMO | `POST actions/previews`, `GET actions/{id}`, cancel | yes (all previews `IN_PERSON_ONLY`) | yes | DEMO | identity; partner approvals |
| F11 schemes | `/app/schemes*` | DEMO | `GET schemes`, `POST schemes/{id}/eligibility-checks`, `GET eligibility-checks/{id}` | yes | yes | DEMO | identity |

Why not more pages connected: every read endpoint that exists is behind identity, and production identity does not exist
(below). Wiring the authenticated hooks before a user can sign in would only produce `unauthorized` screens. The adapter
boundary (`lib/data`) is unchanged, so each hook can be swapped when sign-in lands.

## Real versus illustrative data
Real: weather route, regional satellite/NOAA/roads snapshots, `/app/system` health and capabilities. Illustrative
(`lib/demo/*`, store seed): farms, fields, seasons, soil, indices, tasks, ledger, margin, attribution, outcomes,
markets and prices, forecasts, bids, harvest options, supply, inputs and quotes, scenarios, groups, schemes, actions,
notifications, geometry, ask scripts.

## Production identity (backend, read-only audit)
`core/identity.py` has a local JWKS verifier that the settings validator allows only with `APP_ENV` local/test and
`FARMMARGIN_MODE=demo`; `pilot`/`production` fail closed. So there is no public sign-in path. Owner requirements: an OIDC
provider account (issuer, audience, JWKS URL), a remote-JWKS verifier and membership/tenant mapping in the backend, then a
frontend sign-in that calls `setAccessTokenProvider`. Not built here: no shared account, no browser secret, no bypass.
Note: `EventSource` (job events) cannot send `Authorization`; that stream needs a fetch-based reader or a short-lived ticket.
