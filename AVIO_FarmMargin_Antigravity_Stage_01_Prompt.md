# AVIO FarmMargin AI — Antigravity Stage 01 Implementation Prompt

**Assignment:** foundational backend engineering only  
**Agent:** Antigravity  
**Upstream authority:** `AVIO_FarmMargin_Backend_Master_Prompt.md`, v1.0, to be preserved as `docs/MASTER_SPEC.md`  
**Scope:** P00 (access/design inventory), P01 (engineering harness), and a bounded, non-security-sensitive subset of P02 (application bootstrap)  
**Success:** a reproducible, tested foundation and a precise handoff to Codex; not a completed backend.

---

## 0. Read this first — your role and your authority

You are the implementation agent responsible for routine foundational engineering for AVIO FarmMargin AI. Your work must save the next coding agent from repeating repository setup, dependency investigation, configuration, test infrastructure, boilerplate and documentation. You are not authorized to independently redesign this product or implement its advanced features.

The product is a farm profit intelligence and action engine, not a generic chatbot. It uses a modular Python monolith with separate API, worker, scheduler and inference roles, PostgreSQL/PostGIS/pgvector, Valkey, typed domain services and bounded AI workflows. The eventual farmer-facing product has eleven enhancements (F01–F11) and ten shared services (C01–C10). The supplied master specification is the authority for their definitions.

### 0.1 Required inputs and precedence

1. Locate the original backend master prompt in the repository or attached workspace. It may be named `AVIO_FarmMargin_Backend_Master_Prompt.md` or already exist as `docs/MASTER_SPEC.md`. Read it before making changes, using sections §0–§4, §5.2, §5.3, §7.3, §11, §12, §13, §14 and §15 for this assignment. Read other sections only when a requirement depends on them.
2. Preserve the original master prompt byte-for-byte at `docs/MASTER_SPEC.md`. Record SHA-256. If an existing canonical copy differs, record the conflict; do not replace it silently. If the master is missing, do not invent its contents or treat this assignment as a replacement. Inspect the repository and record the blocker, then stop before spec-dependent edits.
3. This assignment is a **scope restriction**, not a change to the product specification. The master governs architecture, business requirements and safety. This assignment governs what you may implement now. Later Codex work must continue the unmodified master. Where they conflict, do not resolve by silently changing the master; document the conflict and stop the affected task.
4. Inspect repository-local `AGENTS.md` and other applicable instructions; preserve existing code, user edits, branches, lockfiles, tests and frontend. Do not create a competing backend or nested project root if a suitable backend already exists.
5. Do actual work in the current repository, using your terminal, file editor, code navigation and test runner. Do not merely output suggested code, a plan, or fake command results.

### 0.2 Non-negotiable rules

- No destructive git commands, blanket resets, forced pushes, unauthorized commits, secret exposure, external writes or production deployment. Do not touch unrelated frontend files.
- Never claim an installation, test, service startup, benchmark or connectivity check passed without actual evidence. Use `BLOCKED_EXTERNAL` where an unavailable prerequisite prevents verification. Never relabel a failed test as passed.
- No paid services, paid model calls, quota evasion, unreviewed third-party scripts, arbitrary MCP installations, or confidential data sent to external providers. Public upstream documentation may be consulted to verify packages and interfaces. Do not transmit repository contents or private data to external services without authorization.
- Local and synthetic data only. No real farmer records, credentials, live orders, or actual AVIO integrations. Default development mode is `demo`; production/pilot startup must fail closed until real security and release gates are implemented.
- Do not add dependencies merely because they appear in the master. Install only those needed now. Preserve optional/challenger status. Never invent API methods, package versions, image tags, model IDs, licenses or quotas.
- No `pass`, `TODO`, empty functions, fabricated JSON responses or fake success endpoints masquerading as implemented features. Reserved future capabilities may be documented as not implemented; they must not be runnable fake features.
- Work in order, one task at a time, with a narrow test and regression check. If a mandatory dependency fails, complete only independent work; don't bypass phase gates. Do not manufacture empty directories or meaningless tests to increase file counts.
- Do not train or call an LLM for application behavior. This stage is ordinary backend engineering; external AI provider keys are not necessary.

## 1. Scope boundary — exactly what to build

| Work | Antigravity responsibility | Codex responsibility |
|---|---|---|
| P00 | Inspect actual repo/environment; source/access inventory, provisional assumptions and compatibility evidence | Resolve blocked architectural/production decisions |
| P01 | Reproducible tooling, base infrastructure, documentation, skills, CI, test harness, context handoff | Review and extend harness when needed |
| P02 | Only app factory, strict base config, clock/ID helpers, safe errors, liveness/readiness/capability shell, local extension connectivity infrastructure and basic telemetry plumbing | Complete security, domain schemas, tenant RLS, OIDC, consent, money/units, migrations, repositories, outbox, jobs, uploads, audit and full application contracts |
| P03–P14 | Do not implement | All remaining phases, including F01–F11 and C01–C10 implementation |

The limited P02 bootstrap may begin **only after P01 passes its applicable exit gate**. P02 remains incomplete regardless of how many bootstrap tests pass. Do not mark a Cxx or Fxx service complete based on infrastructure tests. If an existing repository has working advanced components, preserve them and describe them; do not replace or disable them arbitrarily.

Explicitly excluded now: farm/field/season persistence, real user authentication and authorization, ledger and accounting, eligibility evaluator, OCR, image classification, satellite computation, forecast algorithms, crop science, RAG/vector retrieval, LangGraph workflows, MCP servers, agent implementation, provider integrations, negotiation, optimization, training, native Rust acceleration, external actions and UI. Do not add placeholder endpoints for these items.

### 1.1 Build order

```mermaid
flowchart TD
    A[AG00 Inspect repo and canonical specification] --> B[AG01 Inventory hardware access and compatibility]
    B --> C[AG02 Establish requirements and durable agent state]
    C --> D[AG03 Reproducible Python tooling]
    D --> E[AG04 Local database and cache infrastructure]
    D --> F[AG05 Test and CI harness]
    C --> G[AG06 Development skills and context recovery]
    E --> H{P01 applicable exit gate passes?}
    F --> H
    G --> H
    H -->|No| Z[Record blocker and hand off independent completed work]
    H -->|Yes| I[AG07 Strict configuration and core utilities]
    I --> J[AG08 Minimal API and capability status]
    J --> K[AG09 Local integration and observability checks]
    K --> L[AG10 Final verification and Codex handoff]
```

Do not proceed into AG07–AG09 if the gate is not met. If infrastructure cannot run, AG03, AG05 (unit/static portions), AG06 and documentation can still be completed independently, with integration gates explicitly blocked.

## 2. AG00 — Repository inspection and preservation

**Master references:** §0.1–§0.3, §4, §14 P00.

1. Identify repository root and backend root using actual git and filesystem inspection. Run read-only commands such as `git status --short`, `git branch --show-current`, `git rev-parse HEAD`, `git ls-files`, bounded directory listings, and inspect applicable repository instructions. A non-git workspace or unborn branch is not automatically an error; record it. Do not initialize/modify git policy without permission.
2. Inspect current `pyproject.toml`, lockfiles, package layout, Compose/CI configuration, tests, environment examples and any existing app. Do not display `.env` contents. Check filenames and redacted existence only.
3. Identify what exists, what is incomplete, what must not be touched, and which proposed files would conflict. Preserve working equivalents instead of duplicating them. Use `rg` or an available equivalent to inspect symbols and references. Do not read large binary files, datasets, model weights, node_modules or entire dependency trees.
4. Preserve the canonical master and compute its hash using a platform-appropriate SHA-256 tool. Record the source and exact hash. Create a small `TaskSpec` for each AG task: ID, source requirement, dependencies, paths, contracts, tests, risks, gate and status. Use an explicit mapping to master phases rather than inventing conflicting phase identifiers.
5. Before touching files, record the baseline revision (or unborn/non-git state), worktree status summary, existing tests and any conflicts. Protect dirty user work. Only edit the intended files.

**Evidence:** `.agent/STATE.md`, `.agent/BLOCKERS.md`, and `docs/architecture/foundation-inventory.md` (or established equivalent), with no secrets or unnecessary identifying system details.

**Done when:** repository structure and boundaries are documented; master hash is recorded; pre-existing changes are protected; every task has a dependency and test definition.

## 3. AG01 — Environment, tools, compatibility and access inventory

**Master references:** §0.2, §3, §4.2, §6.1, §15.2–§15.3, P00.

Implement or prepare `scripts/doctor.py` and the `make doctor` equivalent. Collect actual OS/platform, available CPU/RAM/disk, supported Python, `uv`, Git, Docker/Compose availability and local GPU/VRAM if detectable without installing drivers. Record Rust availability as optional, not a gate. Do not collect serial numbers, machine identity, full env dumps or keys. Missing commands are structured `MISSING` or `UNAVAILABLE`, not tracebacks or success. Separate required from optional checks by phase/profile. Doctor must exit nonzero for a missing prerequisite of the requested profile.

Use Python 3.11 or 3.12 after compatibility inspection; select one supported version, and explain why. Prefer the existing supported Python version if already established. Inspect upstream package metadata/docs for actual compatibility, licensing and maintenance. Verify image extension availability rather than assuming `postgres`, PostGIS or pgvector are interchangeable. Do not claim all master technologies were audited; unneeded ones remain `UNVERIFIED`.

Create `.agent/TOOL_REGISTRY.yaml` with these fields per relevant item: `name`, `role`, `selection` (master ADOPT/BENCHMARK/OPTIONAL/REJECT or conditional), `stage_use`, `upstream_url`, `version_or_digest`, `license_status`, `compatibility_status`, `access_status`, `verified_on`, `evidence_path`, `owner`, `blocker`. Unknown values remain explicitly unknown. Record verified versions only after actual discovery; include lockfile versions when installed.

### Required now versus deferred

| Component | Use now | Boundary |
|---|---|---|
| Python, uv | Runtime and reproducible project dependencies | No model training environments now |
| Ruff and mypy or Pyright | Format, lint, type checking; select one type checker | Preserve existing compatible choices |
| pytest, Hypothesis | Real unit/property test infrastructure | Not business-logic proof |
| FastAPI, Uvicorn, Pydantic, pydantic-settings if compatible | Minimal app and strict settings | No feature endpoints or fake identity |
| HTTPX | API test client; future async provider support documented | No live provider requests |
| PostgreSQL, PostGIS, pgvector, SQLAlchemy 2, psycopg, Alembic | Local infrastructure, test connection and migration tooling initialization where appropriate | No domain schema, RLS or unreviewed migration |
| Valkey | Local cache/broker connectivity | No durable truth stored in cache; no Celery task orchestration yet |
| Docker/Compose | Local isolated service profiles | No deployment or production credentials |
| Pre-commit, gitleaks, pip-audit, Trivy, SBOM tooling | Development checks/CI as compatible | No fake scans; unresolved gates recorded |
| OpenTelemetry | Minimal hooks/plumbing in bounded P02 if useful and tested | No raw private payload logging; defer full monitoring stack |
| Celery, Caddy, Grafana, Prometheus, MLflow, DVC, LangGraph, LiteLLM, pgvector retrieval, scientific/ML/vision packages, Rust | Document role and verification status only | Do not install unused heavy stacks or implement runtime integration |
| Groq, Gemini, OpenRouter, Kaggle, Colab, AVIO, OGD, IMD, CDSE and other data providers | Access/rights checklist only | No signup, keys in chat, calls, data scraping or uploads |
| Superpowers, RTK, Context Mode, Agent Reach, MCP | Local reviewed patterns and future review checklist | No automatic plugin installation, unreviewed executable skill or runtime server |

For public sources in §6, create a compact source/access inventory with names, official reference from the master, role, status (not integrated), required permissions and blockers. Do not discover or invent exact endpoints/resource IDs when unnecessary for foundation work. Record Andhra Pradesh/paddy/Telugu-first as **provisional** only. No claim of AVIO approval, free production hosting, license clearance or field validation.

**Done when:** actual environment and tool checks have evidence, required and optional items distinguished, dependency decisions documented, and live access unknowns visible. Do not hold up independent local setup for optional provider credentials.

## 4. AG02 — Repository structure, documentation and traceability

**Master references:** §0.2–§0.3, §4.1, §14, §15.

Create only necessary paths and files; adapt to existing repository layout. Intended new-project subset:

```text
farmmargin-ai/
  AGENTS.md
  README.md
  pyproject.toml
  uv.lock
  .env.example
  .gitignore
  .pre-commit-config.yaml
  Makefile                  # or equivalent documented task runner
  compose.yaml
  compose.test.yaml
  .github/workflows/ci.yml
  .github/workflows/security.yml
  docs/MASTER_SPEC.md
  docs/requirements.csv
  docs/adr/
  docs/architecture/
  docs/features/            # real requirement contracts, not implementation claims
  docs/runbooks/
  .agent/STATE.md
  .agent/HANDOFF.md
  .agent/BLOCKERS.md
  .agent/TOOL_REGISTRY.yaml
  .agent/TEST_EVIDENCE.jsonl
  .agents/skills/<selected-skill>/SKILL.md
  scripts/doctor.py
  scripts/check_requirements.py
  scripts/session_checkpoint.py
  src/farmmargin/           # only actual foundation modules
  tests/unit/
  tests/db/                 # connectivity/extension checks only
  tests/integration/        # actual foundation checks only
  artifacts/                # ignored; create when writing evidence
```

Create `AGENTS.md` as a short actionable entry point, not another copy of the master. Include authority/precedence, immutable rules, commands, phase pointer, docs index, context recovery sequence and exact safety constraints. Prefer a few hundred words; no lengthy repeated project explanation. Master stays available.

Initialize `docs/requirements.csv` with `requirement_id,feature,source,code_path,test_id,evidence,status`. Use exact status vocabulary from §0.3: `NOT_STARTED`, `IN_PROGRESS`, `IMPLEMENTED_LOCAL`, `VERIFIED_LOCAL`, `BLOCKED_EXTERNAL`, `PILOT_VALIDATED`, `RELEASE_APPROVED`. Preserve preexisting IDs and statuses with evidence. Extract all F01–F11, C01–C10, M01–M11, phase gates, named Fxx tests and E2E-01–15 into identifiable rows; include cross-cutting requirements (privacy, authorization, provenance, finance exactness, context, security, performance and offline) and source section anchors. For other detailed requirements use stable IDs with a documented naming convention and retain their source location. Do not claim an exhaustive traceability audit if it is only an initial inventory; record any not-yet-indexed clauses and have Codex finish reconciliation. Unknown future code paths/tests stay empty or explicitly planned, never fake file links. A feature-level summary row must not become verified when its children are unimplemented.

Generate thin `docs/features/F01.md` through `F11.md` as **navigation/requirement contracts** from §8: exact feature name, problem, scope, dependencies, endpoints, master section, named acceptance tests, release blockers and NOT_STARTED implementation status. Prefer short extracts/references, no new product logic or invented conclusions. Maintain the complete authoritative detail in the master. Do not infer excluded Profit Guardian or Financial Survival Engine as separate features.

Create or reconcile initial ADRs `0001-scope.md`, `0002-runtime.md`, `0003-privacy.md`, `0004-data-rights.md`. Each records decision status, source, alternatives, reasoning, evidence, consequences and open approvals. Existing approved decisions remain intact. Production and pilot decisions requiring AVIO review remain proposed/pending. Use no fake approvals.

Implement `scripts/check_requirements.py` to validate unique IDs, legal statuses, valid source references in the documented format, evidence presence for verified rows and detection of missing referenced local artifacts where appropriate. It must distinguish baseline foundation check from later release check; an unfinished feature is not a foundation test failure but must block a claimed release. Test duplicate IDs, invalid status and falsely verified rows.

**Done when:** traceability is machine-readable, canonical hash is stable, docs do not contradict the master, and future scope is clearly not implemented.

## 5. AG03 — Python development harness and real commands

**Master references:** §3.1, §3.4, §4.2, P01.

Use a `src` layout and `uv` if compatible with the current repository. Initialize an installable package, `pyproject.toml`, project metadata, supported Python requirement, minimal runtime dependencies, development dependency group and separate optional groups only when there is a real use. Pin a compatible dependency resolution with `uv.lock`; run `uv sync --locked` and record actual results. Do not hand-edit lockfiles or guess version constraints. Existing tooling that satisfies the specification may be preserved with rationale. Avoid global environment installs and running as administrator.

Configure Ruff lint and formatting, one type checker, pytest discovery, import paths, test markers (`unit`, `integration`, `db`, or existing equivalent), and pre-commit checks. Use deterministic seeds only when needed, no blanket test skips. `make test` must actually run deterministic unit/property tests. `make lint` must fail on violations. Do not weaken existing lint or type policies merely to pass new code.

Provide a cross-platform task runner (Makefile on supported hosts; documented equivalent if Make is unavailable). Prefer `uv run` for Python commands. Implement real phase-applicable targets:

| Target | Expected actual action |
|---|---|
| `doctor` | Run environment/profile checks with redacted output and truthful exit status |
| `setup` | Sync locked environment |
| `infra-up` | Start only local DB/cache services using reviewed Compose configuration |
| `lint` | Ruff format check, Ruff lint, selected type checker |
| `test` | Run deterministic unit/property test suite |
| `test-integration` | Run explicitly isolated DB/cache/application checks; fail or report blocked if prerequisites missing |
| `audit` | Run available pinned dependency/secret scanning; clearly report missing required scanners and nonzero status when relevant |
| `verify` | Run foundation lint, tests, traceability validation and applicable integration/audit checks; distinguish unit-only result from full verification |
| `api` | Run the actual local app after AG08; if not yet implemented, document pending |

Master targets `migrate`, `seed-demo`, `worker`, `scheduler`, `eval`, `bench` and full `verify` must eventually exist with real behavior. Where no implementation is authorized yet, put them in a documented pending command matrix and assign the remaining requirement to Codex. Do not create no-op targets that print success. If an interface is necessary for a runner, return an explicit nonzero not-implemented result. Do not add a seed routine without domain schemas.

Add `.gitignore` entries for real `.env` files (allow `.env.example`), virtualenv, caches, generated coverage, local DB volumes, model artifacts, notebooks outputs, private data and `artifacts/`. Do not ignore source, required documentation, lockfiles or durable handoff files. Evidence logs must be redacted; keep large logs out of Git by default, and track portable summaries/hashes in the handoff. Existing tracked secrets require a blocker and safe response, not printing or silently rewriting history.

**Tests:** package imports cleanly; test discovery actually runs meaningful tests; requirement checker failure tests; runner commands propagate failures. Record real command, environment, exit code, count and artifact path. A lint pass alone is not a P01 pass.

## 6. AG04 — Local PostgreSQL/PostGIS/pgvector and Valkey infrastructure

**Master references:** §2, §3.1, §4.2, §5.1, §12.1, P01 and bounded P02 preparation.

Prepare `compose.yaml` and `compose.test.yaml` (or compatible existing equivalents) for local `db` and `cache` services. Use actual reviewed, pinned compatible image versions/digests; no `latest`. Prefer a verified image or reproducible Dockerfile that genuinely supports PostgreSQL with both PostGIS and pgvector. If no suitable prebuilt combination is verified, use a reviewed build with versioned compatible extension packages; do not guess an image. Record image/extension versions, upstream source and build constraints. Valkey must be Valkey, not an undisclosed substitute.

- Local development DB/cache ports bind to loopback only if host access is needed; otherwise use internal Compose networking. Use local-only credentials provided securely outside tracked files. Do not expose services publicly. No default production credentials. Use Compose variable substitution and documented config. No secret in command logs or committed URLs.
- Health checks must probe actual PostgreSQL and Valkey readiness (`pg_isready`/appropriate client checks and real `PING` with required auth). Container health is not proof of schema, extension or tenant safety. Use separate test DB name/credentials/volume/project namespace, verify destructive test operations cannot point at non-test DB. Persistent dev volume must not be wiped by tests. Do not run `down -v` on user data.
- Use local bootstrap/initialization for required extensions `postgis` and `vector`, with a dedicated authorized setup role where appropriate. Confirm installed versions and `pg_extension` entries. Use minimal smoke SQL against the isolated test DB: basic query, extension catalog checks and a simple spatial/vector function supported by installed versions. Never treat this as a domain migration or RLS verification.
- Set reasonable local resource limits where supported, restart/health policies and documented cleanup without destructive commands. Keep PostgreSQL as eventual truth; Valkey is disposable. Do not implement DB-backed business models, app tenant roles, RLS, actual ledger tables or data migrations. Alembic may be initialized/configured only if required and compatible; no empty revision marketed as a completed schema. Codex owns migration design and app/migration role policy.

**Tests:** Compose config validates; service startup where Docker available; actual DB connection and extension function probes; actual Valkey `PING`; integration test guard rejects unsafe/non-test database targets; failed/unavailable dependency reported honestly. If Docker unavailable, validate what can be checked statically, record exact blocker, and don't use SQLite as a substitute for real spatial/vector testing.

**Done when:** local infrastructure works on the actual host or remaining blockers are explicitly documented. No claims of production infrastructure or tenant isolation.

## 7. AG05 — Test and CI foundation

**Master references:** §3.4, §12, §13, §14 P01.

Create tests for the implemented foundation, not empty shells for future features. Add shared test settings/fixtures with explicit local/test mode, deterministic configuration, bounded network access and isolated DB/cache. Unit tests should not require external network or credentials. Separate integration suite. Treat skipped tests and unavailable services as distinct from passed tests; record skip reasons and counts. Do not mark tests xfail just to hide failures.

CI should run on the repository's actual supported platform using pinned/reviewed runner actions and the locked environment. Start with lint/type, unit/property and requirement checks. Add an integration job with actual extension-capable DB and Valkey if available, with isolated service configuration. Configure security checks for gitleaks/pip-audit/Trivy/SBOM when applicable and actually runnable. Do not weaken audit findings, publish private artifacts, deploy, call model providers or push to production. If a scanner needs a missing permission/network/download, record the precise blocker instead of fabricating output. Local audit and hosted CI are separate evidence; no claiming hosted CI ran without a run result.

Test meaningful cases such as invalid requirement statuses, duplicate requirement IDs, missing evidence, environment profile missing prerequisites, package import, test DB guard, broken cache/DB connections and future-not-implemented status. Add AG07–09 tests alongside their code if reached. For Hypothesis, use properties over actual implemented pure functions or validated identifiers/contract primitives, not tautologies.

**Done when:** reproducible local test commands pass where applicable, intentional failure tests show failure propagation, CI configuration is valid, and unavailable CI execution is documented. No fabricated coverage percentage or model accuracy.

## 8. AG06 — Development skills and context-saving harness

**Master references:** §0.3, §7.3, §7.5, P01/P12 boundary.

Create the master-listed **development skills** as concise, local, reviewed procedure documents (or reconcile existing equivalents): `backend-architecture`, `plan-task`, `test-driven-development`, `systematic-debugging`, `verification-before-completion`, `context-engineering`, `token-optimization`, `session-handoff`, `mcp-security`, `dependency-auditing`, `data-validation`, `prediction-validation`, `image-processing-validation`, `geospatial-optimization`, `financial-correctness`, `agricultural-safety`, `model-inference-optimization`, `performance-profiling`, `rust-python-integration`, `async-programming`, `database-optimization`, `cache-management`, `agent-evaluation`, `regression-testing`, `documentation`.

Each `.agents/skills/<name>/SKILL.md` has standard `name` and `description` front matter, purpose/activation, required inputs, short numbered procedure, permitted development tool categories, output/evidence contract, invariants, abort/escalation and positive/negative activation examples. Record version and review status; do not claim human review if absent. For later-phase domains, write procedural guardrails tied to the master (e.g. no future leakage for prediction validation, no unconfirmed OCR fields, no cross-tenant RLS bypass, no Rust until profiled). These are documentation, not runtime agents or implemented models. Do not write production skills or install external tool packages now; P08 owns production skill/runtime behavior and P12 owns measured compression experiments. If authoring all listed dev skills is blocked, identify precisely which remain and do not call P01 complete.

Use a lightweight skill index and activation matrix: choose skills by task, include deliberate collisions (e.g. database vs performance, model evaluation vs training), and test metadata/unique names/index completeness and positive/negative routing examples at the documentation level. Do not claim Antigravity or Codex automatically activates a skill unless actual host support is verified. Read reviewed upstream documentation before incorporating outside skill material; no unreviewed executable scripts or network hooks.

Implement the following context controls:

- `.agent/STATE.md` records canonical spec hash, baseline/current commit (or no commit), worktree summary, phase/task, results, next task and blockers. `.agent/HANDOFF.md` records exact files/contracts/commands and evidence links. `.agent/BLOCKERS.md` records blocker, owner, impact, safe independent path and resolution. `.agent/TEST_EVIDENCE.jsonl` is append-only with command, exit code, environment, counts, path/hash and time; redact secrets before persisting. Store full sanitized command outputs under ignored `artifacts/` where practical; if not retained, say so. Do not overwrite previous evidence or fabricate hashes.
- Implement `scripts/session_checkpoint.py` to collect nonsecret git/status and evidence pointers, not to commit, reset or modify user files automatically. Use bounded output and explicit state updates. Provide a context-recovery procedure: read AGENTS, STATE, HANDOFF, affected ADR, task and narrow tests; verify spec hash and actual revision; reconcile dirty state; run smoke check; proceed. Do not store hidden chain-of-thought.
- Use `rg`, targeted file reads, diffs, named tests, summaries of large outputs with paths to full failure logs. Do not repeatedly load the whole master, all skills, lockfiles or repo. Preserve full critical values, errors, rule restrictions and evidence. No measured token-saving claims without a controlled experiment. RTK/Context Mode/Superpowers are optional reviewed development candidates, not a required install.

Perform a **simulated recovery drill**: from the persisted state, reconstruct next task and required files, compare recorded hash/revision and rerun a narrow smoke test. Record exactly how it was simulated; do not claim a real context reset happened if it did not. If agent cannot reset its own chat, give the human a handoff instruction.

**P01 exit checkpoint:** actual reproducible setup, lint and tests, local infra integration, initial dev skills, context recovery evidence and truthful audit status as applicable to this phase. Read the master P01 gate. If unmet, keep P01 open and skip AG07–09; document independent completed work. Do not waive a mandatory gate without approval.

## 9. AG07 — Strict configuration and small core utilities (bounded P02)

**Only start after P01 gate passes. Master references:** §4.2, §5.2, §12.

Create `src/farmmargin/core/config/` and other necessary small modules following the master layout, or reuse compatible existing equivalents. Use one strict typed settings object (Pydantic/settings library as compatible) with explicitly documented environment field aliases. Support `APP_ENV` and `FARMMARGIN_MODE=demo|pilot|production` as appropriate; default `demo` local-only. Do not silently accept invalid mode, invalid numeric limits or invalid port/range. Restrict local dev configuration by mode. Separate unknown optional provider availability from required infrastructure failure. Avoid exposing secrets through settings repr/logging, validation messages or health responses. No actual key values in examples.

`.env.example` must list base local variables (e.g. DB/cache configuration and local artifact root), and document the master future variables `OIDC_ISSUER`, `OIDC_AUDIENCE`, `LLM_LOCAL_URL`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `OGD_API_KEY`, `OGD_RESOURCE_ID`, `IMD_*`, `CDSE_*`, `AVIO_*` as optional/reserved until adapters are implemented. Wildcards are documentation conventions, not literal credentials. Use blank/commented values; no guessed live URLs, tokens or resource IDs. Document env file loading and precedence. Do not make unused provider credentials mandatory for local startup.

Implement minimal config validation, deterministic/injectable UTC clock utilities, request correlation IDs, and an explicit safe error envelope matching §5.2: `{"error":{"code":"...","message":"...","retryable":false,"field_errors":[],"trace_id":"..."}}`. Use timezone-aware datetimes; preserve date-only/local-calendar distinction in docs. Don't implement canonical money, unit conversions, authorization or tenancy logic. Avoid introducing generic abstractions that would constrain Codex's domain design. Never echo arbitrary invalid user inputs, credentials, stack traces or raw exception bodies in responses. Internal logs should be sanitized.

Because real OIDC, consent, RLS, data classification and approval policy are out of scope, **new bootstrap app must refuse pilot/production mode**. A dev login bypass or fake JWT is not an acceptable workaround. If existing app already has approved production capability, preserve it and report the conflict instead of overriding its behavior blindly.

**Tests:** invalid modes, missing required config, optional provider absent, secret-safe repr/error, UTC-aware clock, correlation ID validity, error schema, fail-closed pilot/production startup. No credentials in tests. Record actual outputs.

## 10. AG08 — Minimal FastAPI application, system contracts and OpenAPI

**Master references:** §2.1–§2.2, §4.1, §5.2–§5.3, §12.

Implement `src/farmmargin/main.py` with `create_app()` factory, lifespan-based initialization/cleanup, bounded settings validation, and clear separation of API/router/core/infrastructure. Use existing compatible path if present. Application import must not make external calls or download weights. No heavy computation in API handlers. Avoid global clients at import time. Prefer an explicit async DB/cache probe interface where necessary, with bounded deadlines and cleanup. No arbitrary provider URLs or external network probing.

Only these public infrastructure routes are authorized for a new bootstrap app, relative to the master's `/api/v1` prefix:

| Route | Actual contract |
|---|---|
| `GET /api/v1/health/live` | Reports whether the API process can respond. HTTP 200 when alive; does not imply dependency or feature readiness. |
| `GET /api/v1/health/ready` | Checks actual required local configured dependencies and startup state. Return HTTP 503 with safe status if required dependency unavailable. Distinguish foundation readiness from product readiness. |
| `GET /api/v1/capabilities` | Reports mode, foundation phase status and safe feature availability. F01–F11 are `UNAVAILABLE`/not implemented for the new bootstrap, with concise reason; no fake data, prediction or supplier information. Preserve any verified existing functionality rather than overwrite. |

The exact minimal payload schemas are implementation proposals under the master, not a frozen product API. Use typed Pydantic responses and document all status semantics. Avoid leaking service versions, hostnames, credentials, stack traces, internal topology or precise paths through public responses. If Docker/test dependency is absent, don't return readiness 200 by substituting a mock outside tests. Only local tests can inject test probes and label them accordingly. No route for login, farmers, expenses, predictions, OCR, chat, schemes, orders, MCP, or actions until Codex implements real contracts and authorization. Do not return hardcoded successful sample objects for them. Unimplemented routes should remain absent. OpenAPI should describe only implemented routes; future endpoints documented in master, not as fake live API.

Use request IDs and trace correlation with safe typed error handling, including request validation and unexpected exceptions. Keep framework defaults that are safe; prevent raw exception leakage. Do not implement fake authentication middleware. If exposing OpenAPI/docs locally, keep it local and record production docs policy pending. Use lifespan cleanup, and test with actual TestClient/HTTPX lifecycle support as appropriate to pinned versions.

**Tests:** app factory; liveness actual HTTP 200; readiness dependency success and failure (including timeout) using real local integration plus injected test probes; capability all planned features unavailable with truthful reasons; absence of unimplemented feature paths; safe error structure; OpenAPI contains real route contracts; mode guard; no unexpected external egress. Record which integration checks were actual versus test doubles.

## 11. AG09 — Minimal observability and integration verification (bounded P02)

**Master references:** §2, §11.1, §12.2, §13.1.

Add a minimal reusable logging/correlation layer for app startup, health and local dependency probes. Record duration, outcome, sanitized error code and request/trace ID. Use OpenTelemetry minimal instrumentation only if compatibility and actual use are demonstrated; no requirement to run a Grafana/Prometheus/Langfuse stack now. No raw request bodies, headers, private data, credentials, tokens, high-cardinality sensitive labels or connection strings in logs. Avoid inventing timing targets or benchmarks. If you measure smoke latency, record actual hardware and scope, not a production SLO. Full observability/benchmarking is reserved for later work.

Run local API startup using the documented command, real local DB/cache probes and safe HTTP health requests. Verify failure paths by controlled test dependency failures or separate isolated test configuration; never stop a user's existing service. Ensure readiness recovers when a legitimate dependency becomes available if design supports it. Validate lifecycle cleanup. Produce a small OpenAPI snapshot for the implemented system endpoints under `docs/contracts/` or existing equivalent; document that the remaining API contract inventory is not implemented. Test snapshot reproducibility without asserting nonexistent feature contracts.

**Done when:** actual local startup and dependency health results recorded, failure behavior verified, basic logs safe, and full P02 remains uncompleted. Do not claim auth, tenant isolation, security, or domain correctness.

## 12. AG10 — Final verification and handoff to Codex

Do this regardless of whether earlier tasks are completed or blocked. Stop coding at this boundary; do not start P03 or continue implementing P02. Do not automatically commit unless explicitly authorized by existing repository policy/user. If a commit is allowed, stage only your own reviewed files and record actual revision; otherwise report no commit and current worktree status.

### 12.1 Verify actual work

Run the applicable commands in dependency order. Use the actual supported runner if `make` unavailable:

```bash
make doctor
make setup
make lint
make test
make test-integration
make audit
make verify
```

Run real infrastructure/API smoke checks if authorized and possible. Do not run optional paid/network provider tests. Never run a command you have not implemented without labeling it unavailable. Do not launch deployment or destructive cleanup. Record test counts (passed/failed/skipped), exit codes, env/commit, artifact paths, hashes and blockers. If a command fails, diagnose/fix only within scope, rerun the affected checks and record both old failure and new result. A full foundation `verify` may fail because a required gate is blocked; do not convert it to a false green. Make explicit which master checks are deferred, and why.

### 12.2 Produce a compact, durable handoff

Update `.agent/STATE.md`, `.agent/HANDOFF.md`, `.agent/BLOCKERS.md`, `.agent/TOOL_REGISTRY.yaml`, `.agent/TEST_EVIDENCE.jsonl`, requirements and affected ADRs. Write a short `docs/architecture/foundation-report.md` with scope, actual results, remaining gates, environment choices and caveats. Handoff must be useful to Codex without re-investigating setup; target about 1–2 pages of high-signal material, with pointers to details.

Use this structure for `.agent/HANDOFF.md`:

```markdown
# Codex handoff — Antigravity Stage 01
- Canonical specification path and SHA-256:
- Repo/backend root and baseline/current revision:
- Worktree/commit status (including pre-existing user changes, no secret content):
- P00 status and evidence:
- P01 status and evidence:
- P02 limited bootstrap status (NOT COMPLETE):
- Last completed AG task:
- Exact next task and its master section / requirement IDs:
- Dependencies and actual locked versions (link registry/lockfile):
- File paths and purpose; key symbols and import paths:
- Actual runnable commands and environment setup:
- Actual endpoint paths/status schema (if AG08 completed):
- Database/Valkey setup, extension versions and actual probe results:
- Test commands, exits, counts, evidence artifacts:
- CI/audit status (local vs hosted evidence):
- Blockers, owner, impact, safe independent work:
- Pending ADRs and decisions requiring AVIO approval:
- Features and core services not implemented:
- Minimal reading order for next session:
```

If P01 gate is open, next task must be the earliest unmet foundation task, not P02/P03. If P01 passes, next task is earliest unimplemented P02 requirement: typically core money/units or real identity/data architecture, with Codex deciding order based on dependencies and the master. Do not suggest skipping P02 into prediction or feature development. A partial P02 bootstrap is never a completed P02 phase. Record changes in files and exact evidence, not general claims. Preserve baseline and source hash.

### 12.3 Final response to human (concise)

Report:
1. What actually changed, with important file paths.
2. Phase/task status table, with pass/fail/blocked and why.
3. Actual commands and results, including skips and failures.
4. All limitations, assumptions and decisions made without explicit approval.
5. Current repo/commit status and handoff path.
6. Exact next safe task for Codex.

Do not paste every file, all logs or the full master into chat. Keep full sanitized evidence accessible in the repository and cite its paths. No claims that the eleven features, predictions, image processing, live integrations, field validation, or production system are complete. A smaller verified foundation is better than a larger unverified one.

## 13. Mandatory acceptance checklist

Before stopping, evaluate each item as PASS, FAIL, BLOCKED or NOT_APPLICABLE with evidence (do not use a bare checklist tick as proof):

- [ ] Original master preserved, hash matches, authority and scope restriction documented.
- [ ] Existing user work, frontend and repository history preserved.
- [ ] Actual environment/tool/access inventory and proposed decisions documented.
- [ ] Locked minimal environment, no unused heavyweight AI stack, no guessed versions.
- [ ] Reproducible lint/type/test commands and failure propagation.
- [ ] PostgreSQL with actual PostGIS and pgvector, Valkey, isolated test environment; real probe evidence or explicit blocker.
- [ ] No SQLite substitute or fabricated DB/RLS/domain verification.
- [ ] Requirements/feature index/ADRs/skills/state and handoff files valid and traceable.
- [ ] Simulated context recovery passes or blocker recorded; no claimed token savings without experiment.
- [ ] P01 gate honestly evaluated before limited P02 tasks.
- [ ] If AG07–09 reached: strict config, safe errors, actual local health/capabilities, safe logging and tests; pilot/production disabled for new bootstrap.
- [ ] No unauthorized domain feature, API, MCP, agent, forecast, training, purchase, provider call or deployment.
- [ ] Actual test evidence (including failures/skips), no secrets, no fake feature success.
- [ ] Handoff specifies exact next dependency-ordered master task and reading order; no phase falsely marked complete.

---

## 14. Execute now

Start with AG00. Inspect the actual workspace and master, create the narrow task plan, then implement and verify one dependency-ordered task at a time. Use local tools and reviewed upstream docs only as needed. Do not ask for all future credentials or requirements before starting independent work. If a mandatory blocker occurs, stop that task, complete safe independent work, persist evidence and hand off. Do not broaden scope merely because you have remaining context or time.

**Stop after AG10. Codex owns the remaining advanced backend implementation.**
