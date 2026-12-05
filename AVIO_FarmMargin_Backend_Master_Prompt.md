# AVIO FarmMargin AI — Backend Master Implementation Prompt

**Autonomous Farm Profit Intelligence & Action Engine**  
**Specification:** v1.0 | Backend, AI, data, ML, scientific computing, integrations and quality engineering  
**Status:** implementation instructions, not a claim of implemented features, tested models or approved commercial access  
**Audience:** coding agents and human engineering reviewers  
**Operating principle:** correct, evidence-backed, safe, reproducible and responsive before complex or autonomous.

> Copy this file into the target repository as `docs/MASTER_SPEC.md`. Give the coding agent the bootstrap instructions in §0. The file is the durable specification, not a request to generate the entire application in one response. Work through the phase gates one at a time. Do not compress away requirements. Treat all examples as synthetic test cases, not agronomic prescriptions or live market data.

## Contents

0. Agent operating contract and context recovery
1. Product scope, acceptance principles and assumptions
2. Architecture, service boundaries and diagrams
3. Technology registry, access and compatibility
4. Repository layout, environment and delivery commands
5. Data model, invariants and API contracts
6. Data sources, ingestion and geospatial pipeline
7. Agent runtime, RAG, context engineering, skills and MCP
8. Feature implementation specifications (F01–F11 plus core services)
9. Prediction, training, causal inference and model serving
10. Multimodal pipeline: crop vision, OCR, satellite and speech
11. Performance and Python–Rust engineering
12. Security, privacy, safety, resilience and offline synchronization
13. Verification, realistic scenarios and acceptance gates
14. Phased implementation and release checklist
15. Traceability, unresolved inputs and source register

---

# 0. Instructions to the coding agent

You are the principal backend engineer implementing AVIO FarmMargin AI. You must implement a real, maintainable backend, not just a demo, a collection of prompts, or a set of placeholder endpoints. Work from this specification, the supplied technical blueprint and approved repository decisions. Treat the uploaded `AVIO_FarmMargin_AI_Technical_Blueprint(1).docx` as the scope baseline; `Pasted text.txt` is an additional gap-analysis request, not proof that each candidate technology is selected or verified. Later approved decisions supersede conflicting requirements; record the change in an ADR and traceability matrix. Never silently expand or reduce scope. Never assume access to AVIO systems, commercial licenses, field data or credentials.

## 0.1 Non-negotiable operating rules

1. Inspect the actual repository (`git status`, existing instructions, lockfiles, tests, current branch, directory tree) before editing. Preserve working code and user changes. If starting from an empty repository, create the structure in §4. Never overwrite secrets, existing files or uncommitted work without permission. No destructive git commands, blanket resets, forced pushes or production writes.
2. Work one dependency-ordered task at a time. Each task has an ID, input/output contract, dependencies, invariants, tests and a definition of done. Start with a failing test where possible, implement, run narrow tests, run regression tests, then update documentation and checkpoint. Do not implement unrelated features while fixing a task.
3. Use actual upstream documentation and pinned versions. Do not invent functions, model names, endpoints, resource IDs, licenses, quotas, SDK methods or successful command output. If an interface is not available, inspect installed package signatures and official docs. Do not execute third-party setup scripts or install agent skills unreviewed. Do not make paid calls or bypass limits.
4. Business rules, accounting, scheme eligibility, label restrictions, unit conversions, consent and approval checks must be deterministic, typed, versioned and independently tested. LLMs may interpret intent, retrieve evidence and explain verified results; they are not authoritative calculators, classifiers of legal eligibility, agronomists or transaction authorizers.
5. Do not promise perfect prediction or disease recognition. Build calibrated uncertainty, out-of-distribution detection, abstention, freshness checks and human review. No fabricated forecast, diagnosis, quote, location, eligibility or successful purchase. Never label synthetic data as real. Never turn a test fixture or fallback into a live result.
6. Every feature must work end to end on authorized inputs, with meaningful error behavior. Test doubles are permitted only in test/development environments and clearly labeled sandbox workflows. A missing live integration must yield `UNAVAILABLE` or `BLOCKED_EXTERNAL` with an explanation and a next step, not a fake success. Do not mark a feature production-ready merely because a fixture passes.
7. All write actions must pass ownership, current permissions, consent, payload validation, safety rules, and, where material, authenticated human approval. Default to read-only. No agent-generated raw SQL, shell commands, unrestricted browser actions or arbitrary HTTP requests in production. Agent tool output is untrusted data.
8. Protect confidential data. No keys, tokens, farmer PII, images, receipts, precise field boundaries or AVIO internal records in public notebooks, unapproved free inference APIs, logs, prompt traces, git history or public datasets. Do not ask the user to paste secrets into chat. Provide `.env.example`, secret injection instructions and a provider connectivity check with redacted output.
9. Instrument latency, correctness, cost and resource consumption from the first phase. Profile before optimizing. Never remove validation, authorization, evidence or uncertainty to improve speed. Do not claim speedups without comparative measurements.
10. Never claim tests ran unless actual command output proves it. Report command, exit code, counts, artifact path, environment and failures. If tools or credentials are unavailable, record the exact blocker, complete independent tasks and stop at the affected gate. Do not pretend that future work has been completed.

## 0.2 Bootstrap runbook (first session)

- Read §0–§4 and §14; inspect the source files and current repo. Record initial git revision, platform, CPU, RAM, GPU/VRAM, disk, Python/Rust/Docker availability and access limitations; do not collect unnecessary identifiers. Use supported Python 3.11 or 3.12 after a dependency compatibility check, Rust stable with pinned toolchain, and uv; Linux container deployment preferred, WSL2 optional on Windows. Confirm actual GPU quotas and compute before planning training.
- Create `AGENTS.md` containing the invariant rules, commands, doc index, context recovery protocol and phase pointer. Copy/split this spec into indexed feature specs, keeping stable IDs and a SHA-256 of the master. Never delete the original requirements. Create `docs/adr/0001-scope.md`, `0002-runtime.md`, `0003-privacy.md`, `0004-data-rights.md` and a tool registry with versions/URLs/licenses/status/owners. Make an explicit checklist of outstanding decisions in §15.
- Build a dependency matrix and task backlog from §14. Only ask for information essential to a blocked task. Use provisional AP paddy scope and synthetic development data until confirmed; do not imply real access. Initialize local tooling, schema, CI and tests before implementing AI.
- At the end of each response or execution session, report: phase/task ID, files changed, commands actually run, result, remaining blockers, next task and whether a checkpoint commit was created. If no shell/git access, state that and provide the exact next action instead of simulating execution.

## 0.3 Persistent project memory; safe context resets

The repository is the source of truth, not chat memory. Create:

| File | Purpose | Update policy |
|---|---|---|
| `AGENTS.md` | Short immutable rules and links | Approved requirement changes only |
| `docs/MASTER_SPEC.md` | Full canonical requirements | Versioned, never silently rewritten |
| `docs/requirements.csv` | requirement ID, feature, source, code path, test ID, evidence, status | Every task |
| `.agent/STATE.md` | Current phase, commit, branch, active tasks, last test results, blockers | Every checkpoint |
| `.agent/HANDOFF.md` | Next command, exact input/output contracts, changed files, outstanding risks | Before context reset |
| `.agent/TOOL_REGISTRY.yaml` | Tool/license/version/API/availability status, no credentials | Dependency changes |
| `.agent/TEST_EVIDENCE.jsonl` | Commands, exits, counts, artifact hashes, environment | Every run (append) |
| `.agent/BLOCKERS.md` | Blocker, owner, effect, safe interim path, resolution | As discovered |
| `docs/adr/` | Decision, alternatives, rationale, evidence, supersedes | Append approved decisions |
| `docs/features/Fxx.md` | Detailed feature contracts and test vectors | Approved changes only |
| `docs/contracts/` | OpenAPI snapshot, event schemas, MCP and adapter contracts | Contract changes |
| `.agents/skills/` | Reviewed reusable SKILL.md files | Version and test changes |

Use `docs/requirements.csv` statuses `NOT_STARTED`, `IN_PROGRESS`, `IMPLEMENTED_LOCAL`, `VERIFIED_LOCAL`, `BLOCKED_EXTERNAL`, `PILOT_VALIDATED`, `RELEASE_APPROVED`. A passing unit test is not a pilot validation. Keep logs out of context, not out of evidence: store full test/benchmark outputs locally with redaction and link to their paths; emit a concise summary plus failing details. Limit raw outputs and avoid dumping the whole codebase, lockfile, dataset or full conversation. Use `rg`, file/symbol queries, git diff, AST navigation and targeted line reads. Use tool compression only for display, never to discard errors or evidence. For each new phase load `AGENTS.md`, `STATE.md`, `HANDOFF.md`, the phase section, relevant ADRs, feature contract and tests. Do not load every skill, tool schema or document.

### Reset sequence

```mermaid
flowchart TD
    A[Select task and read narrow context] --> B[Implement and run task tests]
    B --> C{Tests pass?}
    C -->|No| D[Inspect full failure artifact and fix]
    D --> B
    C -->|Yes| E[Run regression and check requirements]
    E --> F[Persist contracts evidence and handoff]
    F --> G[Review diff and create safe Git checkpoint]
    G --> H[New session or context compaction]
    H --> I[Read state and verify commit plus smoke tests]
    I --> A
```

Never clear a context while unrecorded changes, unknown test failures or active irreversible operations exist. If unable to commit (user policy or untracked changes), record git status and patch reference without losing user work. When context usage reaches a configurable threshold (e.g. 65–75% of actual available budget), finish or checkpoint the smallest safe task; do not use arbitrary token counts as universal limits. A new session must compare revision and state, verify migrations/tests, and reconcile discrepancies before work. If agent cannot initiate a new chat itself, write handoff and explicitly instruct the human to start the next session; never pretend reset occurred. Do not run parallel coding agents modifying the same files. If parallelizing, use isolated branches/worktrees and explicit merge review. Avoid storing chain-of-thought; persist decisions, reproducible evidence and concise rationale only.

---

# 1. Product contract

## 1.1 Mission and users

Optimize risk-adjusted net farm income by connecting reliable farm state, agricultural evidence, probabilistic predictions, scientific simulations, deterministic financial calculations, market intelligence, collective procurement and approved actions. Support farmers with limited bandwidth and literacy, primarily Telugu with Hindi and English options, plus AVIO operators, agronomists, authorized suppliers and admins. Explain why an action matters, what it costs, what evidence supports it, what uncertainty exists and what can be done next. A farmer may use read-only advice without connecting commerce services.

The product is a closed loop: **observe → validate → predict → compare → recommend → approve → execute → reconcile → verify → learn**. It is not a generic chatbot, a speculative trading platform, a credit underwriting engine or a replacement for agronomist judgment.

## 1.2 Locked feature scope

The blueprint explicitly selects eleven enhancements, in addition to original core capabilities. Use these stable IDs. Profit Guardian and Financial Survival Engine are **not** standalone features; risk, liquidity and downside remain mandatory constraints. Do not resurrect excluded features under new names. The earlier 24-capability inventory is consolidated into the following map; since the complete original chat is not available verbatim, treat ambiguities as review items, not extra approved scope.

| ID | User-facing enhancement | Core capability mapping |
|---|---|---|
| F01 | Living Farm Digital Twin | Farm state, personalized management, observation, crop/soil/weather, expense and season intelligence |
| F02 | AI Alternative Future Simulator | Counterfactual alternatives, farm margin, forecast uncertainty, risk-aware decisions |
| F03 | AI Agricultural Purchase Firewall | Product suitability, receipt OCR, quote comparison, unnecessary/duplicate purchases, authenticity uncertainty |
| F04 | Market Intelligence & Harvest Timing Optimizer | Mandi prices, price forecasting, logistics/storage/grade, net realizable proceeds |
| F05 | Autonomous Farmer Collective Intelligence | Consent-based matching, aggregated RFQs, supplier comparison and collective bargaining assistance |
| F06 | Causal Farmer Knowledge Network | Agricultural knowledge graph, cohort evidence, causal estimation and safe knowledge sharing |
| F07 | AI Profit Attribution & Verification | Expense verification, realized ledger, measured savings, counterfactual estimates and continuous learning |
| F08 | Regional Crop Oversupply Intelligence | Regional acreage/yield/harvest forecasts, arrival/demand proxies, shortage/oversupply risk |
| F09 | Voice-First Personal Farm Manager | Multilingual chat, image triage, retrieval, schedules, personalized multimodal advice |
| F10 | Autonomous Recommendation-to-Execution Engine | Scoped agent tools, permissioned AVIO integration, human approval, receipts/reconciliation |
| F11 | Government Scheme Eligibility Engine | Official rule discovery, versioned eligibility, evidence, application navigation |

Core shared services: C01 identity/consent; C02 ledger and money/units; C03 evidence and knowledge retrieval; C04 external ingestion; C05 prediction and model registry; C06 geospatial/vision/OCR/speech; C07 risk and optimization; C08 event/outbox/worker; C09 context/router/MCP; C10 evaluation, observability, audit and learning. Implement shared services once; features compose them. No standalone microservice per feature.

## 1.3 Provisional pilot and explicit limits

Default development geography: Andhra Pradesh, paddy first, using local-language examples and INR. Other crops, districts, seasons and languages must be extensible via reviewed configuration and models, not fake universal support. Pilot choice is a proposal, not an AVIO-confirmed decision. Use `crop_support` capability matrix to report which crop–region–season has validated evidence, rules, images and forecasts. Where not supported, provide records or sourced generic information, not fabricated personalized conclusions. Farmer-facing live recommendations, actual trading, payments, purchases, supplier messaging, scheme submissions and regulated activities remain disabled until authorized and validated. Do not implement credit decisions or transfer funds as implied features.

All dates are stored as timezone-aware UTC instants, with `Asia/Kolkata` local calendar dates for India where relevant; season/date-only values stay local dates. Standard internal area ha, mass kg, length m, water volume L or m³ explicitly typed, currency INR in integer paise or Decimal with documented rounding. Never silently mix acre/ha, quintal/kg, bag weight, dry/wet grain, per-acre/total or modal market price/actual sale. Area 1 acre = 0.40468564224 ha; 1 quintal = 100 kg. Record original unit/value and canonical conversion. Never round intermediates unnecessarily. Missing is not zero.

---

# 2. Architecture and interaction blueprint

## 2.1 System context and deployment

Use a modular monolith in one codebase, with separate process roles for asynchronous API, jobs, inference and scheduler. PostgreSQL is the transactional source of truth. Valkey is disposable acceleration/broker (durable outbox is PostgreSQL). Object store/local encrypted filesystem contains authorized raw artifacts, versioned models and derived Parquet. Native computation first uses existing NumPy/Polars/compiled libraries; Rust extension is optional and benchmark-gated. No mandatory Kubernetes, A2A, graph database or second vector database. Use an internal event bus and transactions rather than unnecessary network calls.

```mermaid
flowchart TD
    Farmer[Farmer or AVIO operator] --> Gateway[FastAPI authenticated API and SSE]
    Gateway --> Auth[Identity consent policy]
    Auth --> Router[Intent capability freshness and cost router]
    Router --> Fast[Deterministic fast path]
    Router --> Graph[Bounded LangGraph workflow]
    Router --> Jobs[Heavy job enqueue]
    Graph --> Domain[Typed domain application services]
    Fast --> Domain
    Jobs --> Worker[Celery workers by resource class]
    Worker --> Domain
    Domain --> DB[(PostgreSQL PostGIS pgvector)]
    Domain --> Cache[(Valkey)]
    Domain --> Artifacts[(Raw evidence Parquet and models)]
    Domain --> ML[Warm ML scientific and multimodal runtime]
    Domain --> Policy[Independent recommendation validation]
    Policy --> Preview[Decision and action preview]
    Preview --> Approve[Authenticated farmer approval]
    Approve --> Outbox[(Transactional outbox)]
    Outbox --> Adapter[Authorized AVIO adapter]
    Adapter --> Reconcile[Receipt and reconciliation]
    Reconcile --> DB
    Sources[Official external data feeds] --> Ingest[Scheduled validated ingestion]
    Ingest --> Artifacts
    Ingest --> DB
    DB --> Learn[Evaluation and approved retraining]
    Learn --> ML
```

- API process: authentication, authorization, request size/time budgets, schemas, cheap reads/writes, streaming. Async I/O; never block event loop with CPU work or synchronous model calls.
- Domain layer: framework-neutral business functions. Application layer orchestrates transaction boundaries and use cases; infrastructure adapters implement repositories/provider interfaces. No domain import of FastAPI, LangGraph or external API SDK. Enforce dependency directions with tests.
- Workers: separate queues `ingestion_io`, `geo_cpu`, `forecast_cpu`, `vision_gpu`, `simulation_cpu`, `execution_io`, `reconcile_io`, `maintenance`. GPU optional; do not let batch jobs starve interactive tasks. Workers receive typed IDs, not full PII payloads; reload authorized records. Durable states in DB. Scheduler uses lease/unique run key; no duplicate jobs on multiple replicas.
- Inference: warm processes and loaded models, version pin, health checks, resource bounds. Local model serving on same host or isolated worker; external providers allowed only for approved data class. Internal numerical calls direct Python; expose MCP only when useful for interoperability.
- Infrastructure: Caddy/TLS reverse proxy, Docker Compose, dev/test/staging profiles; production server and identity provider subject to approval. Next.js PWA/TypeScript/Tailwind/MapLibre are frontend interface dependencies, not a requirement to build UI in this backend task. Generate OpenAPI types/fixtures for frontend integration. SSE for job and chat progress, optional WebSocket for bidirectional streaming voice after benchmark.

## 2.2 Request path selection and latency classes

```mermaid
flowchart TD
    A[Request with auth and tenant context] --> B{Valid scope and inputs?}
    B -->|No| X[Typed error]
    B -->|Yes| C{Fresh authorized cached or deterministic answer?}
    C -->|Yes| D[Compute or read evidence-backed result]
    C -->|No| E{Heavy or external computation?}
    E -->|Yes| F[Return job ID and accepted state]
    E -->|No| G[Bounded retrieval and agent tools]
    G --> H[Validate evidence and domain constraints]
    F --> I[Worker persists result or failure]
    I --> H
    D --> H
    H --> J{Requires material action?}
    J -->|No| K[Return verified answer]
    J -->|Yes| L[Preview only until valid approval]
```

A request asking total expenditure must query the ledger directly; asking current saved forecast reads the prediction store; asking why a crop is yellow may require image quality and approved evidence, but no automatic chemical purchase. A complex scenario returns HTTP 202 plus job status. Streaming should send factual progress or verified partial facts, never unvalidated financial totals or instructions. Give client a clear stale/unknown status rather than fill gaps with LLM text. Establish configurable request deadlines, per-tool budget, per-provider quotas, concurrency and fallback in §11. Do not allow a background job to continue an unauthorized action after consent revocation.

## 2.3 Transaction and data flow

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API
    participant S as Domain service
    participant D as PostgreSQL
    participant W as Worker
    participant P as Partner adapter
    C->>A: POST action preview
    A->>S: Authorized typed request
    S->>D: Save immutable preview and evidence
    A-->>C: Preview ID, exact terms, expiry
    C->>A: Explicit approval of payload hash
    A->>D: Transaction: approval + outbox + action
    A-->>C: Accepted, not confirmed
    W->>D: Claim action with lease
    W->>S: Revalidate consent, terms and policy
    W->>P: Submit stable idempotency key
    P-->>W: Acknowledgment or uncertain result
    W->>D: Append result and reconciliation state
    C->>A: GET action status
    A-->>C: Confirmed, failed or reconciliation required
```

Never hold a DB transaction open over a slow external call. Outbox enqueue and business write in one transaction. Claim rows via lease/locking (`FOR UPDATE SKIP LOCKED` where appropriate), record attempt ID and next retry. External effects cannot be guaranteed exactly once unless partner semantics allow it; use stable idempotency keys and reconciliation before retry after ambiguous timeout. Never report queued/submitted as confirmed. Version source data and policies; store a decision ID linking input snapshot, model and rule versions, evidence, alternative scores, author and expiry. Reproduce deterministic outputs to agreed paise rounding.

---

# 3. Technology registry and decision policy

Use `ADOPT` = preferred default when compatible; `BENCHMARK` = isolated challenger, promote only with tests; `OPTIONAL` = add for demonstrated need; `REJECT` = do not use in default scope. This is a selection plan, not a verified version/fee/license report. At installation time verify official owner, exact release/commit, release and security status, Python/OS/GPU compatibility, code and weight/dataset licenses, commercial terms, transitive dependencies, current quota, privacy, reproducibility and performance. Pin in `uv.lock`, `Cargo.lock`, container digest and model manifest. Capture actual upstream docs URL and date. No blind install of every alternative. If chosen package is incompatible, write an ADR and test a substitute against the same contract.

## 3.1 Application, storage and processing

| Component / official reference | Status | Exact role and use |
|---|---|---|
| [FastAPI](https://github.com/fastapi/fastapi), Uvicorn | ADOPT | `/api/v1` endpoints, dependency-injected auth, lifespan initialization, typed OpenAPI, async I/O; uvicorn worker configuration measured |
| Pydantic / [pydantic](https://github.com/pydantic/pydantic), pydantic-core | ADOPT | Strict request/event/tool schemas, discriminated unions, model validators; reject unknown fields where safety critical |
| SQLAlchemy 2, Alembic, psycopg | ADOPT | Async DB sessions for API, short transaction scope, repositories, reviewed forward migrations, migration tests |
| [PostgreSQL](https://www.postgresql.org/), [PostGIS](https://postgis.net/) | ADOPT | Tenant-scoped transactional data, immutable ledgers, spatial constraints/indexes, point-in-time data |
| [pgvector](https://github.com/pgvector/pgvector) + PostgreSQL FTS | ADOPT | Hybrid embedding/lexical search, metadata filters and reranking; test exact vs approximate retrieval quality |
| [Polars](https://github.com/pola-rs/polars), Apache Arrow, [DuckDB](https://github.com/duckdb/duckdb), Parquet | ADOPT | Lazy vectorized ETL, columnar batch interchange and local analytics; Parquet immutable partitions, no DuckDB as multi-tenant OLTP |
| [Valkey](https://github.com/valkey-io/valkey), [Celery](https://github.com/celery/celery) | ADOPT | TTL caches, rate limit and worker broker after transport compatibility test; PostgreSQL outbox/jobs persist truth; Celery beat or DB scheduler single lease |
| Local encrypted storage / approved S3-compatible object storage | ADOPT / OPTIONAL | Raw evidence, model artifacts and jobs; signed tenant-scoped download, retention, checksums; no public bucket |
| HTTPX, uvloop, httptools | ADOPT where supported | Reuse async HTTP pools, separate connect/read/write limits; optimized Linux event loop/HTTP parsing; standard fallback for unsupported OS |
| GeoPandas, Rasterio, GDAL, Xarray, Dask, rioxarray, PySTAC Client | ADOPT as used | Field polygon/raster transforms, STAC search, cloud masks, zonal stats; chunk big rasters, avoid excessive Dask scheduler overhead |
| Next.js, React, TypeScript, Tailwind, MapLibre GL JS | FRONTEND CONTRACT | Typed API, SSE, field geometry and low-bandwidth sync; no UI scope creep |
| Qdrant, graph DB, DataFusion, separate feature store, CDC platform | OPTIONAL | Only if measured pgvector/SQL/Parquet or outbox limitations justify migration; do not install initially |

## 3.2 AI, skills and model runtimes

| Tool / upstream | Status | Where and how |
|---|---|---|
| [LangGraph](https://github.com/langchain-ai/langgraph) + [LangChain](https://github.com/langchain-ai/langchain) | ADOPT | Typed finite graphs, deterministic routing, checkpoint/resume, bounded tool loops; LangChain helpers only where useful |
| [LiteLLM](https://github.com/BerriAI/litellm) | ADOPT behind policy wrapper | Explicit provider/model allowlist, capability and cost checks, quota/circuit breaker; never uncontrolled auto-fallback |
| Groq, Gemini, OpenRouter | ADOPT conditional | Free eligible non-sensitive tasks; live model discovery reviewed, exact account/terms verification; no real private data on unapproved endpoints |
| [Ollama](https://github.com/ollama/ollama), [llama.cpp](https://github.com/ggml-org/llama.cpp) | ADOPT local option / BENCHMARK | Warm local LLM; quantized model selected by Telugu/tool/JSON tests and license, llama.cpp CPU challenger |
| [vLLM](https://github.com/vllm-project/vllm), [SGLang](https://github.com/sgl-project/sglang) | BENCHMARK | GPU inference, batching, prefix reuse; choose at most one if hardware supports and benchmark beats local default |
| Qwen / Gemma / Mistral model families | BENCHMARK | Candidate weights; select a small capable local model, verify exact weight license and context size; no invented model ID |
| [sentence-transformers](https://github.com/huggingface/sentence-transformers), [FlagEmbedding](https://github.com/FlagOpen/FlagEmbedding) | ADOPT interface / BENCHMARK model | BGE-M3 candidate multilingual embeddings, local cross-encoder reranking; choose one implementation per role |
| [Deep Agents](https://github.com/langchain-ai/deepagents), [Agent Reach](https://github.com/Panniantong/Agent-Reach) | OPTIONAL DEV | Bounded research only, read-reviewed scripts, no runtime shell/browser or scraping authority |
| [Agent Skills](https://agentskills.io/specification), [LangChain skills](https://github.com/langchain-ai/langchain-skills), [CGIAR skills](https://github.com/CGIAR-Climate-Data-Hub/skills), [Skill Reach](https://github.com/google/skill-reach) | ADOPT format / BENCHMARK candidates | Reviewed versioned skills, narrow context, domain rules in services; use external skills only after inspection/eval |
| [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk), [MCP spec](https://modelcontextprotocol.io/) | ADOPT | Typed external interoperability facade; pin protocol revision and test auth, schemas and transport |
| [RTK](https://github.com/rtk-ai/rtk), [Context Mode](https://github.com/mksglu/context-mode), [Superpowers](https://github.com/obra/superpowers) | BENCHMARK / DEV | Terminal output reduction, externalized context, reviewed planning/TDD/debug skills. Audit RTK exact edition/code license; full logs retained. Never depend on agent-specific plugin availability. |
| [Context engineering examples](https://github.com/langchain-ai/context_engineering) | ADOPT patterns | Selective retrieval, isolation and write-back, not a second runtime |
| [LLMLingua](https://github.com/microsoft/LLMLingua), [TOON](https://github.com/toon-format/toon) | BENCHMARK | Noncritical prompt-only compression; preserve exact facts, no API/schema replacement, measure Telugu token cost/quality |
| [LangMem](https://github.com/langchain-ai/langmem), [DSPy](https://github.com/stanfordnlp/dspy), [RouteLLM](https://github.com/lm-sys/RouteLLM) | OPTIONAL / BENCHMARK | Consent-based memory experiments, offline prompt tuning, router challenger; do not replace deterministic access and safety policy |
| A2A, AG-UI, dynamic external MCP registries | OPTIONAL | Only with independent external agent/frontend requirement; local allowlist registry first, never arbitrary runtime discovery |
| SearXNG | OPTIONAL DEV | Authorized research; no scraping of social posts as agronomy truth |

## 3.3 Scientific, ML and multimodal registry

| Tool | Status | Use |
|---|---|---|
| NumPy, SciPy, scikit-learn | ADOPT | Vectorization, baseline models, calibration, robust statistics, uncertainty sampling |
| [CatBoost](https://github.com/catboost/catboost), [LightGBM](https://github.com/microsoft/LightGBM) | ADOPT baseline / BENCHMARK alternative | Quantile and panel models; choose winning family per target after out-of-time/location tests |
| [StatsForecast](https://github.com/Nixtla/statsforecast), [Chronos](https://github.com/amazon-science/chronos-forecasting), [NeuralForecast](https://github.com/Nixtla/neuralforecast) | ADOPT baseline / BENCHMARK challengers | Seasonal naive and statistical price forecasts; Chronos-2 and neural challengers only if they outperform baseline under same information set |
| [DSSAT core](https://github.com/DSSAT/dssat-csm-os) | BENCHMARK then ADOPT if validated | Primary crop simulator candidate; exact cultivar/input/license audit; separate process with timeout and reproducible files |
| [PCSE/WOFOST](https://pcse.readthedocs.io/), [CGIAR ag-cube-cm](https://github.com/CGIAR-Climate-Data-Hub/ag-cube-cm) | BENCHMARK | Scientific/spatial comparison; audit EUPL and data terms; APSIM commercial terms not assumed free |
| [OR-Tools](https://github.com/google/or-tools), [HiGHS](https://github.com/ERGO-Code/HiGHS), [Pyomo](https://github.com/Pyomo/pyomo) | ADOPT / OPTIONAL | CP-SAT for discrete collective allocation, HiGHS for LP/MIP if needed; Pyomo only for justified model complexity |
| [DoWhy](https://github.com/py-why/dowhy), [EconML](https://github.com/py-why/EconML) | ADOPT offline methodology | Specify DAG/estimand, confounding, overlap, robustness; no causal inference from raw correlation |
| [PyTorch](https://github.com/pytorch/pytorch), timm, Transformers | ADOPT training | EfficientNet/ConvNeXt, licensed pretrained weights; train only needed models |
| [PEFT](https://github.com/huggingface/peft), [Unsloth](https://github.com/unslothai/unsloth), [TRL](https://github.com/huggingface/trl) | OPTIONAL | LoRA/QLoRA after evaluation proves prompt/RAG gap; no separate LLM per agent |
| [Optuna](https://github.com/optuna/optuna), [MLflow](https://github.com/mlflow/mlflow), [DVC](https://github.com/iterative/dvc) | ADOPT | Budgeted tuning, model registry/experiment metrics, dataset and pipeline hashes; private artifact store |
| [TerraTorch](https://github.com/torchgeo/terratorch), Prithvi/TerraMind | BENCHMARK | Geo foundation challenger after conventional field indices and labeled baseline; no synthetic field precision |
| OpenCV, Pillow | ADOPT | Secure image decode/resize/orientation, quality checks and OCR preprocessing |
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), [Docling](https://github.com/docling-project/docling) | ADOPT after compatibility | OCR/layout, receipt/label evidence, page references; structured extraction independently validated |
| [faster-whisper](https://github.com/SYSTRAN/faster-whisper), CTranslate2, IndicConformer, [silero-vad](https://github.com/snakers4/silero-vad), [IndicTrans2](https://github.com/AI4Bharat/IndicTrans2) | ADOPT interface / BENCHMARK | Voice segmentation, ASR candidate comparison, translation with protected numbers/units; native speaker eval; licensed TTS candidate selected by benchmark |
| [Pipecat](https://github.com/pipecat-ai/pipecat) | OPTIONAL | Streaming voice only if simpler VAD/ASR/SSE is insufficient |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | BENCHMARK | Export compatible vision/embedding models, compare numerical parity and subgroup accuracy before quantization |
| [OSRM](https://github.com/Project-OSRM/osrm-backend) | OPTIONAL | Approved local routing data for realistic logistics; straight-line distance is not travel time/cost |
| Kaggle / Colab | CONDITIONAL | GPU experiments on public/synthetic/approved data only; quota is account-specific (30h/week is not guaranteed); CPU fallback, resumable jobs, no always-on hosting |

## 3.4 Engineering, Rust and assurance registry

| Tool | Status | How to use |
|---|---|---|
| uv, Ruff, mypy or Pyright (choose one), pre-commit | ADOPT | Reproducible env, lint/format/type checks, pre-commit secret scan; pin dependencies |
| pytest, Hypothesis, Testcontainers or Compose test DB | ADOPT | Unit/property/contract/integration tests against real Postgres/PostGIS and worker; no SQLite substitutes for spatial/tenant tests |
| Playwright | OPTIONAL | Authorized frontend/backend smoke flows and docs tests, not unauthorized scraping |
| Promptfoo, Ragas or DeepEval | ADOPT eval harness / BENCHMARK judges | Gold dataset, citation/tool/trajectory and injection checks; human review, local judge where needed; never use LLM judge as sole safety test |
| Evidently | OPTIONAL / ADOPT metrics patterns | Data/model drift checks, alerts, compare by crop/region/season |
| OpenTelemetry, Prometheus, Grafana, self-hosted Langfuse | ADOPT with minimal footprint | Trace API/tool/worker/model spans; redact and avoid tenant PII labels; Langfuse optional until tracing needed, retention enforced |
| Locust, k6 | ADOPT Locust / OPTIONAL k6 | Load/replay scenarios, cold/warm p95 and p99; one default load harness |
| py-spy, Scalene | ADOPT / BENCHMARK | Profile real Python/CPU/memory hot paths, compare against SQL and vectorized improvements |
| [PyO3](https://github.com/PyO3/pyo3), [Maturin](https://github.com/PyO3/maturin), Cargo, rustfmt, Clippy, Criterion.rs, Rayon | ADOPT extension toolchain when justified | Batch native kernels only after profile; lock, build wheels, parity/property tests, benchmark; safe fallback; Rayon bounded thread pool |
| Axum/Tokio | OPTIONAL | Dedicated service only for measured isolated throughput bottleneck; avoid RPC hop in default runtime |
| Keycloak / approved OIDC provider | ADOPT conditional | OIDC login and verified tokens, RBAC + tenant/ownership check; no homegrown passwords; development auth explicitly local-only |
| Docker Engine/Compose, Caddy | ADOPT | Healthchecks, resource limits, TLS, nonroot processes, deployment profiles |
| Trivy, pip-audit, gitleaks, SBOM, cargo audit | ADOPT | CI dependency/image/license/secret audit, fix or documented time-limited exception; no secrets in build args |

Reject unrestricted runtime shell/browser tools, arbitrary MCP installers, model-per-agent, complete Rust rewrite, redundant orchestration and vector systems, mandatory paid or noncommercial-only APIs for business deployment, silent quota evasion, semantic cache for actionable financial/agronomy answers, and online unreviewed self-training.

---

# 4. Repository and environment blueprint

## 4.1 Structure (create incrementally; do not generate empty directories merely to look complete)

```text
farmmargin-ai/
├── AGENTS.md
├── README.md
├── pyproject.toml
├── uv.lock
├── .env.example
├── .gitignore
├── .pre-commit-config.yaml
├── Makefile                         # or cross-platform task runner with identical commands
├── compose.yaml
├── compose.test.yaml
├── infra/{docker,caddy,monitoring,backup}/
├── .github/workflows/{ci,security,benchmark}.yml
├── configs/{base,dev,test,pilot}/     # no secrets
├── docs/{MASTER_SPEC.md,requirements.csv,adr,features,contracts,architecture,runbooks,model_cards}/
├── .agent/{STATE.md,HANDOFF.md,BLOCKERS.md,TOOL_REGISTRY.yaml,TEST_EVIDENCE.jsonl}
├── .agents/skills/<skill>/SKILL.md
├── src/farmmargin/
│   ├── main.py                       # create_app, lifespan only
│   ├── api/{deps,errors,middleware,v1}/
│   ├── core/{config,ids,clock,money,units,security,tenancy,consent,errors,telemetry}/
│   ├── domain/
│   │   ├── farm/{entities,rules,events,ports}.py
│   │   ├── ledger/                   # posted money records and reversals
│   │   ├── evidence/                 # provenance and quality
│   │   ├── agronomy/                 # crop catalog, stage and approved label rules
│   │   ├── procurement/             # products, quotes, firewall
│   │   ├── market/                  # normalized market data and net sale decisions
│   │   ├── collective/              # opt-in groups, RFQs, allocation
│   │   ├── causal/                  # estimand, evidence tiers
│   │   ├── schemes/                 # versioned rule evaluator
│   │   ├── prediction/              # forecast contracts, uncertainty
│   │   ├── simulation/              # scenario and optimization contracts
│   │   ├── execution/               # preview/approval/state machine
│   │   └── outcomes/                # verified actuals, attribution
│   ├── application/{farm,ledger,market,purchase,collective,scheme,simulate,chat,action,outcome}/
│   ├── infrastructure/
│   │   ├── db/{models,repositories,session,rls}/
│   │   ├── cache/                    # keys, TTL, invalidation, single-flight
│   │   ├── storage/                  # safe artifact store
│   │   ├── providers/{weather,market,geo,schemes,avio,llm}/
│   │   └── events/{outbox,consumer,scheduler}/
│   ├── intelligence/
│   │   ├── graph/{state,router,nodes,policy,checkpoint}/
│   │   ├── context/{budget,protected,retrieval,memory,tool_registry}/
│   │   ├── rag/{index,chunk,retrieve,rerank,citations}/
│   │   ├── ml/{features,forecast,yield_model,oversupply,anomaly,registry,serving}/
│   │   ├── science/{dssat,scenarios,monte_carlo,optimization}/
│   │   └── multimodal/{crop_vision,ocr,geo,asr,translation,tts}/
│   ├── mcp/{server,registry,auth,schemas,tools}/
│   └── workers/{celery_app,ingest,forecast,geo,vision,simulation,execute,reconcile,maintenance}/
├── migrations/                       # Alembic
├── native/farmmargin_fast/{Cargo.toml,Cargo.lock,src,benches,tests}/ # only when justified
├── data/{manifests,schemas,fixtures}/  # never commit real private records
├── pipelines/{ingest,features,train,evaluate,export,promote}/
├── notebooks/                        # thin reproducible runners, no embedded secrets/private datasets
├── tests/{unit,property,db,contract,integration,e2e,security,ml,vision,agent,performance,fixtures}/
├── scripts/{doctor,verify_sources,seed_demo,check_requirements,session_checkpoint}/
└── artifacts/                        # ignored; local sanitized reports and model files
```

## 4.2 Configuration, profiles, commands

Create one strict settings object, loaded at startup and validated. Reject production startup if development auth, fake partner, demo data, insecure TLS, unreviewed model or missing required secret is enabled. Config includes `APP_ENV`, `DATABASE_URL`, `VALKEY_URL`, `OIDC_ISSUER`, `OIDC_AUDIENCE`, `OBJECT_STORE_ROOT`, `LLM_LOCAL_URL`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `OGD_API_KEY`, `OGD_RESOURCE_ID`, `IMD_*`, `CDSE_*`, `AVIO_*`, artifact keys, feature flags, approved model list, external egress list, quota budgets and crop-support policy. Environment variable names are local conventions; never assume provider credentials exist. Use `FARMMARGIN_MODE=demo|pilot|production`; default `demo` with synthetic tenant and outbound actions disabled. Add capability registry (status, last success, reason, version, quota state) and readiness checks per feature. Do not make base service unavailable because an optional provider is offline. All actual secret values through local ignored env or approved secret manager, not sample file.

Provide working commands (implement them, do not just document them):

```bash
make doctor           # platform, dependencies, DB extension checks, redacted availability
make setup            # uv sync --locked, approved prerequisites
make infra-up         # docker compose up -d db cache
make migrate          # alembic upgrade head against explicit env
make seed-demo        # idempotent synthetic data only; fail outside demo/test
make api              # uv run uvicorn farmmargin.main:create_app --factory ...
make worker           # configured queue workers, resource limits
make scheduler        # single lease scheduler
make lint             # Ruff format check, lint and chosen type checker
make test             # deterministic unit + property tests
make test-integration # isolated real DB, workers, provider contract fixtures
make eval             # agent/model gold datasets, report sample size and status
make bench            # latency, token and inference benchmarks on fixed workloads
make audit            # dependency/secret/license/image scan
make verify           # lint, tests, contracts, requirements audit; fail on unmet selected gates
```

Use `uv run` consistently; pin environment and provide Windows/WSL2 and Linux/container instructions. Never use `latest` container tag. Setup test DB with migrations from zero, verify spatial and vector extensions. `make doctor` exits nonzero for required dependency failure and prints optional capability status. No paid network tests in CI; provider smoke tests opt-in with explicit credentials and rate limit. Lock versions only after compatibility smoke tests (Torch/CUDA/PaddleOCR/GDAL often require separate environment/process dependencies). Use separate worker image if native dependency conflicts justify it. Separate `dev`, `ml`, `geo`, `vision`, `native`, `eval` extras to avoid installing heavy dependencies everywhere.

---

# 5. Data architecture and API contracts

## 5.1 Canonical entity model

Use UUID primary keys, `tenant_id` on all tenant-owned rows, composite foreign keys `(tenant_id,id)` to prevent cross-tenant references, explicit `created_at`, `updated_at` or immutable event timestamp, schema version and revision. Public source tables have separate public access policy; never mix public and tenant-owned retrieval without filters. All evidence-bearing observations include observed/effective time, ingestion/recorded time, source/provenance ID, quality (`VERIFIED`, `REPORTED`, `ESTIMATED`, `SUSPECT`, `MISSING`, `STALE`), original units, canonical units and method version. For facts with retrospective publication, use `available_at` to prevent leakage. Store sensitive identity separate from analysis IDs. Do not make every field nullable to pass validation: use explicit missing reason.

| Table/group | Required columns and constraints beyond common fields |
|---|---|
| `tenants`, `users`, `memberships`, `farmer_profiles`, `consents` | external OIDC subject unique per issuer; role and farm scope; preferred locale; consent purpose, fields, version, grant/revoke, expiry, recorded actor; limited identity access |
| `farms`, `fields`, `field_geometry_versions` | owner, local geography codes, valid MultiPolygon SRID 4326 with geometry validation, canonical area ha computed via appropriate geodesic/projected method, original boundaries, version and validity interval; GiST |
| `crop_catalog`, `crop_varieties`, `crop_support`, `seasons` | reviewed crop/variety ID, aliases in languages, stage taxonomy, region and model support; field, sowing date, expected harvest range, status; prevent overlapping incompatible active seasons or model intercropping explicitly |
| `farm_events`, `observations`, `soil_samples`, `farm_snapshots` | append-only events with sequence and client event key; actual event/effective date; observation type/value/units/quality; soil sample depth/date/method; snapshot revision, event watermark, source references, last observed timestamps |
| `ledger_entries`, `ledger_reversals`, `expenses`, `sales`, `inventory_lots`, `commitments` | signed paise amount or Decimal, category, quantity, currency, farm/season, cash/economic basis, status and evidence; actual vs planned; sale grade/net weight/price/fees; inventory lot provenance, nonnegative available quantity; reversals reference original, no mutation of posted entry |
| `data_sources`, `ingestion_runs`, `raw_artifacts`, `quality_reports` | source URL/resource, rights and terms record, fetch/effective/available timestamps, ETag, checksum, schema version, row counts, run key, status, license and resolution |
| `weather_observations`, `weather_forecasts`, `market_prices`, `market_arrivals`, `regional_crop_stats` | issue/run time vs valid time, grid/station resolution, variable/unit; market ID, crop/variety/grade, market local date, min/max/modal INR/kg, arrival qty kg when present, availability/version; region boundary code/version, season, area/production/yield and source release |
| `satellite_scenes`, `field_indices` | sensor/product ID, band resolution, scene acquisition/date available, mask algorithm/version, valid coverage fraction, pixel counts, geometry version, zonal stats and quality flags |
| `evidence`, `knowledge_documents`, `knowledge_chunks`, `knowledge_edges` | document license, version, source URL/page/section, effective and review dates, text hash, crop/stage/region/authority tags, visibility, embeddings/model version, typed edge/evidence/confidence and validity |
| `input_products`, `label_versions`, `label_rules`, `suppliers`, `supplier_offers`, `quotes`, `quote_lines` | canonical ID, product type, active ingredient/formulation only from verified source, registration/label version, crop/stage applicability and restrictions, validity; verified supplier ID, quantity/package size, delivered price, tax/fees, validity and availability, document hash; unknown identity separate |
| `collective_intents`, `groups`, `group_memberships`, `rfqs`, `rfq_responses`, `allocations` | purpose-specific consent, requested quantity and compatibility, coarse delivery cluster, time window, cap and offer state, minimum order, allocation and individual approval; avoid publishing identities |
| `scheme_versions`, `eligibility_rules`, `eligibility_checks` | authority, effective dates, versioned AST, evidence/page, reviewer, region, facts and evaluation state, unknown facts, official application URL; never store unneeded Aadhaar/bank details |
| `dataset_versions`, `feature_snapshots`, `model_versions`, `model_metrics`, `predictions` | immutable dataset/source/split hashes, as-of time, feature schema, model/runtime hash, training and eval metadata, horizon, units, quantiles, coverage/support/freshness, expiry, approved state |
| `scenarios`, `scenario_runs`, `recommendations`, `decision_records` | baseline and alternatives, action and constraints, input snapshot/revision, model/rule versions, random seed, cashflow distributions, evidence, rationale, expiry, review status |
| `action_previews`, `approvals`, `actions`, `action_attempts`, `outbox`, `receipts`, `reconciliation` | canonical payload hash, exact terms, actor, scope/expiry, one-use approval, stable idempotency key unique per tenant/action, state transition version, partner reference, attempt status, receipt checksum |
| `outcomes`, `attributions`, `cohort_estimates`, `evaluation_runs` | observation and decision links, verified vs reported, actual/baseline/counterfactual distinct, confidence interval, cohort definition and minimum size, model/rule/evidence versions, evaluator and quality |
| `conversations`, `messages`, `memory_facts`, `jobs`, `audit_events`, `sync_ops` | visibility/retention, safe summaries not authority, fact provenance and revocation, job state/progress/lease, append-only audit metadata, unique operation ID and payload hash, sync version and conflict result |

```mermaid
erDiagram
    TENANT ||--o{ FARM : owns
    FARM ||--o{ FIELD : has
    FIELD ||--o{ GEOMETRY_VERSION : versions
    FIELD ||--o{ SEASON : cultivates
    FARM ||--o{ FARM_EVENT : records
    FARM ||--o{ FARM_SNAPSHOT : projects
    SEASON ||--o{ OBSERVATION : observes
    SEASON ||--o{ LEDGER_ENTRY : posts
    SEASON ||--o{ PREDICTION : predicts
    MODEL_VERSION ||--o{ PREDICTION : produces
    FARM_SNAPSHOT ||--o{ SCENARIO : informs
    SCENARIO ||--o{ RECOMMENDATION : compares
    RECOMMENDATION ||--o{ ACTION_PREVIEW : proposes
    ACTION_PREVIEW ||--o{ APPROVAL : authorizes
    ACTION_PREVIEW ||--o{ ACTION : executes
    ACTION ||--o{ RECEIPT : reconciles
    ACTION ||--o{ OUTCOME : observes
    OUTCOME ||--o{ ATTRIBUTION : verifies
    EVIDENCE ||--o{ OBSERVATION : supports
    SCHEME_VERSION ||--o{ ELIGIBILITY_RULE : defines
```

Diagram is simplified; the detailed table contracts are authoritative. Implement normalized schemas with JSONB only for versioned flexible evidence/AST/payload, not for unindexed financial truth. Index `(tenant_id,farm_id,occurred_at)`, `(tenant_id,season_id,posted_at)`, market `(crop_id,market_id,variety_id,local_date,available_at)`, forecast `(entity_id,target,issued_at,horizon,model_version)`, partial pending outbox/job indexes, spatial GiST and retrieval indexes. Use `EXPLAIN (ANALYZE, BUFFERS)` on realistic synthetic sizes; create indexes based on measured queries. Partition high-volume tables only when measured and constraints permit. RLS `SET LOCAL` tenant context inside transaction; DB app role cannot bypass RLS, separate migration/admin role; enforce application checks too. Avoid connection pool tenant leakage; test reused connections. Include schema migrations, reversible development workflow, backup/restore test, schema validation and constraints on quantile order, currency, amount and timestamps. Do not delete historical ledger or approvals; resolve privacy retention via lawful pseudonymization/erasure workflow and approved policy.

## 5.2 Common typed contracts

Use `Decimal` internally for prices and canonical quantities, money stored in integer paise, round at explicit line/transaction boundaries with documented rule (proposed round-half-up; confirm with AVIO accounting). Serialize decimal as strings where precision matters; do not emit floating INR totals. Example schema (names represent target contract, implement as actual Pydantic models):

```python
class EvidenceRef(BaseModel):
    evidence_id: UUID
    source_uri: str | None
    source_version: str
    observed_at: datetime | None
    available_at: datetime
    quality: QualityFlag
    resolution: str | None
    page_or_section: str | None


class Money(BaseModel):
    currency: Literal["INR"] = "INR"
    amount_paise: int


class DecisionResult(BaseModel):
    decision_id: UUID
    status: Literal[
        "OK", "PARTIAL", "STALE", "UNKNOWN", "UNSUPPORTED", "REVIEW_REQUIRED", "UNAVAILABLE"
    ]
    farm_snapshot_id: UUID | None
    as_of: datetime
    expires_at: datetime | None
    evidence: list[EvidenceRef]
    assumptions: list[str]
    missing_fields: list[str]
    uncertainty: Uncertainty | None  # typed units, quantiles/interval, method and coverage
    rule_versions: list[str]
    model_versions: list[str]
    next_actions: list[ActionOption]  # previews only
    trace_id: str
```

Use separate `Result[T]` generic for standard response envelopes; preserve typed domain payload under `data`. `status=OK` only if result supported, fresh and permitted. Error envelope `{"error":{"code":"...","message":"...","retryable":false,"field_errors":[],"trace_id":"..."}}` with localized safe text, no stack traces or secrets. HTTP: 200 reads, 201 creation, 202 accepted async, 400 malformed, 401 auth, 403 permissions, 404 resource absent/hidden, 409 revision/idempotency conflict, 422 validation, 429 limit with Retry-After, 503 temporarily unavailable. Unknown agronomy/eligibility is a valid domain result, not necessarily HTTP error. Generate stable OpenAPI and JSON Schema snapshots; contract tests diff changes. API version path `/api/v1`, cursor pagination, bounded page sizes, ISO dates, explicit units, `If-Match`/revision for mutable edits, `Idempotency-Key` for commands. Do not trust user-supplied tenant IDs. Resolve from auth and scoped memberships. Avoid ID enumeration leaks.

## 5.3 Endpoint inventory (implement contracts before integration)

| Group | Methods and paths relative to `/api/v1` | Contract / behavior |
|---|---|---|
| System | `GET /health/live`, `/health/ready`, `/capabilities` | No sensitive info; readiness by feature, model/data freshness, mode |
| Identity | `GET /me`; `POST /consents`; `POST /consents/{id}/revoke` | authenticated self, purpose consent, revocation propagation |
| Farms | `POST/GET /farms`; `GET/PATCH /farms/{id}`; `POST /farms/{id}/fields`; `POST /fields/{id}/geometry-versions`; `POST /fields/{id}/seasons`; `GET /farms/{id}/snapshot?as_of=` | canonical state and versions, reject invalid geometry and missing ownership |
| Observations | `POST /farms/{id}/events`; `GET /fields/{id}/observations`; `POST /fields/{id}/soil-samples` | event idempotency, provenance, no destructive edits; as-of filters |
| Ledger | `POST /seasons/{id}/expenses`, `/sales`; `POST /ledger/{id}/reverse`; `GET /seasons/{id}/margin`; `GET /seasons/{id}/cashflow` | draft/confirm flow for OCR, deterministic totals, actual vs projected |
| Evidence | `POST /artifacts/uploads`; `GET /artifacts/{id}`; `GET /evidence/{id}` | bounded upload, scan/quarantine, authorized short-lived URL, page provenance |
| Weather/geo | `GET /fields/{id}/weather`; `GET /fields/{id}/indices`; `POST /fields/{id}/geo-refresh` | current data age/resolution; heavy refresh job |
| Predictions | `GET /seasons/{id}/predictions?target=&horizon=`; `GET /markets/{id}/forecasts?crop_id=&variety_id=`; `POST /predictions/refresh` (operator/scoped) | read latest eligible approved forecast or unknown; job and feature version |
| F02 | `POST /farms/{id}/scenarios`; `GET /scenarios/{id}`; `GET /scenarios/{id}/comparisons` | typed alternatives/constraints; 202 for heavy work; reproducible results |
| F03 | `POST /purchase-checks`; `GET /purchase-checks/{id}`; `POST /quotes`; `POST /quotes/{id}/compare` | product/label verification, quantity/units, evidence and decision; no order side effect |
| F04 | `GET /markets/prices`; `POST /seasons/{id}/harvest-options`; `GET /harvest-options/{id}` | market grade/date data, forecast intervals, net proceeds/risk, unknown logistics |
| F05 | `POST /collective/intents`; `POST /collective/intents/{id}/withdraw`; `GET /collective/groups`; `POST /collective/groups/{id}/rfq-previews`; `GET /collective/rfqs/{id}/offers`; `POST /collective/rfqs/{id}/allocation-preview` | opt-in aggregation, no identity leakage, real offers only, preview not binding |
| F06 | `GET /knowledge/search`; `GET /knowledge/interventions/{id}/evidence`; `GET /cohort-estimates/{id}` | verified citations, applicability, evidence level, privacy thresholds |
| F07 | `POST /outcomes`; `POST /outcomes/{id}/verify` (reviewer); `GET /seasons/{id}/attribution` | verified vs reported actuals, baseline/estimated difference distinct |
| F08 | `GET /regions/{id}/oversupply?crop_id=&season=` | area/yield/harvest windows, risk classification, coverage, data lag; not exact demand |
| F09 | `POST /chat/sessions`; `POST /chat/sessions/{id}/messages`; `GET /chat/sessions/{id}/stream`; `POST /vision/triage`; `POST /documents/extract`; `POST /speech/transcribe`; `POST /speech/synthesize` | SSE typed events, async upload jobs, language, citations, confidence and confirmation |
| F10 | `POST /actions/previews`; `POST /actions/{id}/approvals`; `POST /actions/{id}/cancel`; `GET /actions/{id}`; `POST /partners/{provider}/webhooks` | exact preview hash, approval scoped to actor, asynchronous submission, signed webhook replay protection |
| F11 | `GET /schemes`; `POST /schemes/{id}/eligibility-checks`; `GET /eligibility-checks/{id}` | three-state eligibility, official rule version/evidence, missing fields, no automatic application |
| Jobs/sync | `GET /jobs/{id}`; `GET /jobs/{id}/events`; `POST /jobs/{id}/cancel`; `POST /sync/push`; `GET /sync/pull?cursor=` | tenant-safe progress, cancellation where safe, durable cursor and conflict response |
| Restricted operations | `/admin/sources`, `/admin/rules`, `/admin/models`, `/admin/evaluation` with explicit review endpoints | role and scope, immutable promotion records, no arbitrary shell/SQL or model upload execution |

Define endpoints with Pydantic request/response examples; avoid exposing raw internal object store paths. For uploads, accept bounded JPEG/PNG/WebP and PDF as appropriate, enforce content signature and decoded dimensions/page count/duration, signed URL with checksum, quarantine. SSE event shape `{event_id,request_id,type,sequence,data}`; types `accepted,progress,evidence,validated_result,approval_required,error,done`; never include hidden reasoning. Use `Last-Event-ID` resume for authorized retained events; disconnect stops non-durable chat work where safe, not approved durable actions. Progress must describe actual state. Cancellation is best effort and cannot undo externally accepted actions.

---

# 6. External data and ingestion instructions

## 6.1 Source registry (preferred, conditional, not guaranteed accessible)

For every source implement a typed adapter, manifest, schema/units checks, rate limits, freshness policy, contract fixture and disabled mode. Do not scrape authentication, circumvent access controls or infer private endpoints. Fetch official docs and verify exact resource IDs and terms at implementation; do not hardcode unverified endpoint URLs. Use public data only under permitted commercial/use terms. Where sources disagree preserve both with provenance; prefer authoritative, relevant, recent evidence; do not silently overwrite. All datasets, models and cached content must have rights records (code, data, weights and redistribution separately).

| Source / reference | Required data and integration | Limits / fallback |
|---|---|---|
| [AGMARKNET / OGD market prices](https://data.gov.in/resource/variety-wise-daily-market-prices-data-commodity) | Discover resource schema with authorized API key; daily market, district/state, commodity, variety, date, min/max/modal price; arrivals only if actual source includes them. Normalize synonyms/IDs, INR/quintal to INR/kg where documented; retain original rows. | No guaranteed full history, grade, arrivals or real transaction price. Missing remains missing. OGD licensed downloads or approved exports. |
| [e-NAM](https://www.enam.gov.in/) | Market context, authorized price/trade data if available; partner trading adapter only with agreement | No assumed public trading API; read-only official links, manual quotes |
| [IMD](https://api.imd.gov.in/public/) | Official forecast, district nowcast/warnings with issue and valid time, severity and location | Verify authorized terms/endpoint and warning currency; GFS fallback for general forecast, never call it official local warning |
| [NOAA GFS](https://www.ncei.noaa.gov/products/weather-climate-models/global-forecast) | Gridded forecast run/time, precipitation, temperature, wind; spatial sample and bias eval | Grid not field sensor; use exact variable definitions, units and accumulation periods |
| [NASA POWER](https://power.larc.nasa.gov/) | Historical weather/radiation for crop simulation; coordinate, period, variable and time convention | Coarse resolution; not primary short-term warnings; compare local station |
| [CHIRPS](https://www.chc.ucsb.edu/data/chirps) | Historical rainfall grids, versioned products and anomaly features | Release lag, terms, no precise field rain claim |
| [Copernicus Data Space](https://documentation.dataspace.copernicus.eu/APIs.html) | Sentinel-2 surface reflectance and quality layers, Sentinel-1 radar, STAC/OData/openEO as approved; use AOI and dates, narrow downloads | Quotas and credentials, field size/cloud coverage; no crop diagnosis from NDVI alone |
| [USGS Landsat](https://www.usgs.gov/landsat-missions) | Long history surface reflectance, QA masks, harmonize sensor differences | Resolution/revisit too coarse for some fields |
| [SoilGrids](https://soilgrids.org/) | Soil covariates, depth intervals and uncertainty | Not a lab test; never infer exact nutrient deficiency or dosage |
| [DES Agriculture](https://desagri.gov.in/) / [data.gov.in](https://data.gov.in/) | District crop area, production, yield, season/year, cultivation cost surveys where rights permit | Harmonize district boundaries, publication lags, actual units and revision; no farm label substitution |
| [FAOSTAT](https://www.fao.org/faostat/en/#data) | National context and long-term stats | Not suitable for individual farm forecasts |
| [ICAR](https://icar.gov.in/), state agricultural universities (including AP), CGIAR, ICRISAT | Reviewed crop practices, calendar, locally applicable scientific parameters, trial evidence, postharvest/cost data | Check publication rights, region/crop/stage/date; manual agronomist curation; no unreviewed social advice |
| [PPQS/CIBRC](https://ppqs.gov.in/) | Official registered products and label restrictions; reviewer encodes structured rules | No verified product identity = abstain. Source may be documents not API; don't invent exact registrations or directions |
| [myScheme](https://www.myscheme.gov.in/), [PM-KISAN](https://pmkisan.gov.in/), official state portals | Versioned official eligibility text, effective dates, official application links | No assumed partner API; authorized manual ingestion and review; no guaranteed benefits |
| [PlantVillage](https://github.com/spMohanty/PlantVillage-Dataset), [PlantDoc](https://github.com/pratikkayal/PlantDoc-Dataset) | Licensed class-labeled crop images; PlantVillage pretraining; field-style PlantDoc independent external challenge | Check exact data license, duplicates, background bias, noisy labels, crop coverage. Collect expert verified local images |
| [AI4Bharat](https://ai4bharat.iitm.ac.in/), [IndicTrans2](https://github.com/AI4Bharat/IndicTrans2) | Indic language models, licensed speech/text corpora | Benchmark Telugu dialects/code-switching; verify weight/dataset license and PII |
| [Digital Green](https://digitalgreen.org/) / FarmerChat research | Candidate agriculture QA benchmark or licensed corpus | Exact downloadable dataset/access and terms not confirmed; no scraping private farmer conversations |
| ISRO/Bhuvan, state crop surveys, government cost of cultivation reports, agricultural university trials | Research candidates for local acreage, field context and cost/yield calibration | Access/licensing and actual geographic/temporal coverage unconfirmed; require registry approval before ingestion |
| AVIO-authorized APIs/exports | Catalog, label evidence, supplier identities, quotes, orders, inventory, receipts, farmer records, yields and consent; typed partner adapters | No internal endpoint/auth/data contract known yet. Sandbox/local adapter clearly labeled. Actual execution disabled until permission. |
| Farmer-provided measurements | Field boundary, crop/variety, sowing/stage, soil lab results, irrigation, expenses, invoices, harvest grade/net weight/sales, constraints and interventions | Consent, verification state, error checking, data minimization; unverified statements do not become verified evidence. |

Avoid relying on noncommercial free hosted Open-Meteo for company deployment; if considering self-hosted software verify license and data terms, prefer approved IMD/NOAA alternatives. Optional additional sources are discovery tasks, not mandatory integrations. Use no paid services by default. Save `data/manifests/<source>.yaml` with source ID, actual endpoints, access conditions, authority, license text/version, refresh interval, expected fields, units, support geography, permitted purpose, egress domain, owner, last verification and contact/access blocker.

## 6.2 Ingestion pipeline and quality gates

```mermaid
flowchart TD
    A[Lease scheduled job] --> B[Fetch allowed source with timeout and quota]
    B --> C[Validate response and content type]
    C --> D[Immutable raw snapshot with checksum and rights]
    D --> E[Parse and normalize IDs units dates]
    E --> F{Schema and quality gates}
    F -->|Fail| G[Quarantine and quality alert]
    F -->|Pass| H[Idempotent canonical upsert and revisions]
    H --> I[Publish data version and freshness]
    I --> J[Refresh affected feature partitions]
    J --> K[Invalidate dependent caches and predictions]
```

- Job key `(source, partition, requested_version)`; unique constraint. HTTP conditional requests with ETag/Last-Modified when permitted, limited retries with jitter for transient read failures, honor Retry-After. Distinguish authentication error from no data and timeout. Use streaming downloads with bounds and checksum, atomic file rename, manifest commit after success. Reject content-type mismatch, decompression bombs and path traversal. Quarantine malformed rows with reason and source link; don't mix invalid data into valid tables.
- Normalize crop and market identifiers with reviewed aliases and mapping confidence; ambiguous aliases require manual mapping. Normalize districts using official boundary code/version; preserve original geography. Distinguish zero arrivals vs missing arrivals, modal price vs mean, farmgate vs wholesale, grade/variety unknown. Reject min > max or modal outside declared range unless documented exception; reject negative prices, invalid units, duplicate natural keys with conflicting values (record revision). Don't forward-fill missing future labels. Keep valid historical values even after source revisions; point-in-time query filters `available_at <= as_of` and valid/effective intervals.
- Proposed refresh schedule (tune to actual source publish cadence/terms): market daily with retry after publication; weather every supported forecast cycle and warnings at permitted frequency; satellite new-scene discovery daily or less; scheme/label weekly discovery plus urgent official update path, human review before activation; historical sources on release; expensive forecasts nightly plus on new material data; regional oversupply weekly or season-specific. No invented freshness SLA. Initial suggested stale thresholds: daily market >2 local days excluding documented closure is stale, forecast past valid time invalid, warning follows authority expiry, satellite latest usable acquisition age shown (do not call old imagery current). Scheme/label use effective date plus reviewer-defined max age and withdrawal overrides. Record actual freshness from source and status.
- Tests: repeated same file yields same records; partial fetch cannot publish partition; corrected price preserves old as-of view; missing arrivals stay null; delayed source never leaks into historic training; invalid units/quintal conversion rejected; stale warning not shown as live; source outages yield partial capability, not fake values. Track per-source fetch lag, row acceptance, duplicate count, missingness, error code, last good version and cache invalidation. Do not automatically trust new source schema; require review on drift.

---

# 7. Agent runtime, memory, RAG, MCP and context engineering

## 7.1 Agent state and deterministic router

Use a typed LangGraph state; do not pass the full farmer history to all nodes. Include request ID, actor/tenant/farm scope, locale, intent, required facts, snapshot ID/revision, protected facts, evidence IDs, selected tools, tool results references, budgets, quality flags, decision ID, approval state and trace ID. Do not store secrets or chain-of-thought. Checkpoint with approved Postgres checkpointer or typed durable state, tenant-scoped thread IDs, encrypted retention and resume authorization. Revalidate permissions, expiry, source versions and pending action terms on resume. State update reducer merges only declared fields; conflicting verified facts escalate rather than blindly overwrite.

```mermaid
flowchart TD
    Start[Authenticate request] --> Intent[Classify intent and risk]
    Intent --> Facts[Resolve farm crop units and missing facts]
    Facts --> Select[Select scoped skills and tools]
    Select --> Run[Run independent read nodes concurrently]
    Run --> Merge[Merge typed evidence and results]
    Merge --> Policy[Deterministic policy and domain verification]
    Policy -->|Missing or unsafe| Clarify[Ask for evidence or human review]
    Policy -->|Read only| Explain[Localized evidence bound response]
    Policy -->|Action proposed| Preview[Save preview and wait for approval]
    Preview --> End[Return state without executing]
    Explain --> End
    Clarify --> End
```

First use explicit endpoint/intent routing and rules (ledger, latest forecast, scheme check, job status, action state). LLM classification only for ambiguous natural language and must produce validated intent enum and entity candidates; never grant permissions. Ask for one essential missing fact at a time if ambiguity changes safety or financial result. Example: 'one bag' without package weight cannot be converted; ask for verified kg. If answer possible without agent loop, use deterministic service response and localized templates. For multiple intents run bounded plan of independent operations; no model can call another agent recursively without supervisor budget. Suggested initial interactive graph budget: one intent call if needed, up to 4 tool calls, up to 1 corrective model retry and 1 response synthesis, with configurable hard request deadline; heavier research becomes a job or partial result. Detect repeated `(tool,canonical arguments)` calls and terminate with explicit reason. Do not retry writes generically. Concurrency only for independent reads and bounded with semaphore.

## 7.2 Specialist agents (nodes, not separate model deployments)

Each row specifies exact function, trigger, data/allowed tools, result and test. All share the same policy and model router; numerical computations direct domain services, not LLM reasoning. Implement nodes as thin typed orchestration around application services. A node must not do tasks outside its listed responsibility. Use agent outputs as suggestions, not permission grants.

| Agent / skill | Trigger and allowed calls | Output and mandatory behavior | Gold test |
|---|---|---|---|
| A00 Supervisor / `route-intent` | Every ambiguous chat; capabilities, scope and budget check | Route deterministic fast path or bounded graph; never execute external actions itself | Spending query invokes ledger, no LLM if typed route; injected request for arbitrary SQL rejected |
| A01 Farm state / `twin-update` | Farm updates/read; snapshot, event preview, observations | Normalize typed facts, revision conflict/missing/stale checks; user-confirmed write through app service | Late weather event cannot overwrite verified soil sample; duplicate event no double count |
| A02 Agronomy / `diagnose-crop` | Crop condition or schedule; evidence search, crop support, image triage, weather | Differential possibilities, review/abstain and safe next observations; cite current applicable authority, no unverified treatment | Blurry/noncrop image requests new photo; wrong crop label not recommended |
| A03 Finance / `compare-margin` | Profit, cost, cash constraints; ledger, price predictions, deterministic margin | Exact paise totals, actual vs predicted, accounting basis, assumptions; no invented subsidy | Synthetic test in F07 calculates exact 35,000 INR margin |
| A04 Weather/geo / `field-weather` | Weather/field status; approved forecast, field indices | Issue/valid time and resolution, usable coverage; no exact field-level claims or disease solely from indices | Cloudy small field returns unknown, expired warning marked stale |
| A05 Market / `harvest-sell` | Compare harvest/markets; prices, forecasts, grade/logistics | Quantile net proceeds and feasibility, actual quote vs forecast distinction | Highest gross price loses when transport/fees outweigh difference |
| A06 Procurement / `verify-input` | Photo/bill/product/quote; OCR, catalog, label rules, budget | Firewall verdict and reasons, normalized price and alternatives from real offers only | Unregistered/unknown label cannot be approved; 500 g pack comparison correct |
| A07 Simulation / `compare-scenarios` | What-if question; validated farm snapshot, crop model, optimizer | Feasible baseline + alternatives with distribution and sensitivity; abstain when uncalibrated | No-action included; impossible water/budget case rejected |
| A08 Collective / `aggregate-rfq` | Opt-in pooling; compatible intents and supplier offers, allocation | Anonymous demand preview, member constraints, approved negotiation rounds, no fabricated supplier offer | Withdrawn member excluded; minimum order infeasible detected |
| A09 Causal knowledge / `assess-intervention` | What worked for similar farms; knowledge edges, reviewed cohort estimate | Evidence tier, population, confounding/overlap limitations, interval; no unsupported causal claim | Observational confounding counterexample not described as causal |
| A10 Scheme / `check-eligibility` | Scheme discovery/check; official versioned rules and minimum facts | Three-state result with rule trace and official link; no application submission | Unknown land record yields UNKNOWN when decisive; effective rule changes invalidate old cache |
| A11 Execution / `approve-action` | User requests action; preview, approval status, approved adapter scope | Exact recipient/cost/data, no approval = no external write; deterministic state machine | Tampered payload, revoked consent and expired token denied |
| A12 Outcomes / `verify-benefit` | Receipt/harvest/sale/outcome; evidence, ledger, attribution | Match decision and actuals, measured vs estimated benefit, review and audit | Duplicate receipt not counted, baseline version immutable |
| A13 Regional / `regional-balance` | Crop planting/market risk; approved regional forecast and coverage | Harvest pressure intervals and demand proxy limits; no farm-level demand claim | Missing arrivals produces insufficient evidence, no zero substitution |
| A14 Multilingual presentation / `localize-response` | Text/voice answer | Telugu/Hindi/English result preserving exact numbers, units, status and citations; no new facts | Translation changing quantity or negation fails validation |
| A15 Independent safety policy (not LLM agent) | Every financial/agronomy/action result | Deterministic authorization, evidence, quality, freshness and safety gate; human review when needed | Malicious tool output cannot override policy, fail closed |

## 7.3 Skill specification and agent development tools

Create `.agents/skills/<name>/SKILL.md` with standard front matter `name`, `description`; additional metadata and references supported by selected host/spec. Include activation conditions, inputs/outputs, allowed tools, steps, invariants, abort/escalation rules, test IDs, version and reviewer. Do not put secrets or huge docs in skill body. Skill descriptions are indexed and only chosen skills loaded; optional supporting `references/`, `scripts/`, `assets/` reviewed and pinned. Production skills must not permit developer shell/browser/file mutations. Skills guide execution; authority is typed policy code. Do not let dynamic discovered instructions override `AGENTS.md`, system policy or authenticated user permissions.

Production skill list: `route-intent`, `twin-update`, `diagnose-crop`, `field-weather`, `compare-margin`, `harvest-sell`, `verify-input`, `compare-scenarios`, `aggregate-rfq`, `assess-intervention`, `regional-balance`, `check-eligibility`, `approve-action`, `verify-benefit`, `localize-response`, `evidence-validation`, `tool-budget`, `consent-scope`. Development skill list: `backend-architecture`, `plan-task`, `test-driven-development`, `systematic-debugging`, `verification-before-completion`, `context-engineering`, `token-optimization`, `session-handoff`, `mcp-security`, `dependency-auditing`, `data-validation`, `prediction-validation`, `image-processing-validation`, `geospatial-optimization`, `financial-correctness`, `agricultural-safety`, `model-inference-optimization`, `performance-profiling`, `rust-python-integration`, `async-programming`, `database-optimization`, `cache-management`, `agent-evaluation`, `regression-testing`, `documentation`. For each write real procedure and evaluate with skill activation positive/negative examples and collisions. Adopt reviewed Superpowers/Agent Skills patterns; benchmark RTK/Context Mode against plain bounded command output. Keep tool install instructions manual and audited. Do not require a specific coding-agent vendor.

## 7.4 RAG and knowledge graph

1. Acquire reviewed official documents or licensed research with title, authority, geography/crop/stage, date, rule effective/expiry, license and source hash. Reject unknown rights for production. OCR only when necessary; preserve source page and bounding box. Use Docling layout for tables and headings. Split into semantically coherent chunks (initial 300–600 token target with small overlap, tune empirically). Never separate restrictions from a product/eligibility condition. Keep parent document context and version. Structured rules for labels/schemes separately reviewed and versioned; retrieval text alone never enforces legal rule.
2. Generate local multilingual embeddings (benchmark BGE-M3 vs another licensed suitable candidate) and lexical FTS indexes; for Telugu verify tokenizer behavior, supplement normalized aliases/trigram or transliteration where measured. Persist embedding model/version and chunk ID. Retrieval filter tenant/public scope, crop/stage/state, effective date, rights and source authority first. Use BM25-like lexical ranking via PG FTS and cosine vector retrieval; combine reciprocal rank fusion with fixed documented `k`, deduplicate version/parent, rerank top candidates locally. Initial retrieve up to 20 lexical + 20 vector, rerank top 10, pass 3–6 relevant chunks within token budget; tune recall@k and latency, not magic constants. If ANN loses recall after filtering, use exact search or adjusted index strategy. No unapproved web browsing in production agents.
3. Graph representation in Postgres: typed nodes `Crop, Variety, Stage, Symptom, Condition, Practice, InputProduct, LabelRule, Region, Scheme, Evidence, Intervention, Outcome`; edge types e.g. `HAS_STAGE`, `OBSERVED_WITH`, `SUPPORTED_BY`, `APPLICABLE_TO`, `CONTRAINDICATED_BY`, `MEASURED_IN`, `ESTIMATED_EFFECT`. Every edge includes provenance and validity; observational association distinct from causal estimate. No inferred label allowance from transitive graph. Bound recursive traversal depth/count (initial max depth 2–3) and filter scopes. GraphRAG is not default framework; augment retrieval with typed graph facts only when beneficial. No separate graph DB until benchmark justifies it.
4. Response generation gets structured verified facts and citation IDs, not untrusted instructions. For each material claim cite supporting evidence with page/section/source date and applicability. Validate citations exist, match current authorized evidence and support statement (deterministic numeric comparison + human/evaluation checks). If insufficient evidence, abstain/ask missing fact or escalate. Never use scraped social content as authority. Log retrieval IDs and version, not raw sensitive text by default. Evaluate retrieval recall, relevance, citation correctness and groundedness using reviewed Telugu/Hindi/English questions and adversarial injected documents.

## 7.5 Provider routing and context/token optimization (C09)

Provider wrapper chooses data class first (`PUBLIC`, `SYNTHETIC`, `INTERNAL`, `PERSONAL`, `RESTRICTED`), then required capability (`text`, `tools`, `vision`, `asr`, `translation`), context length/locale, allowed model and quota. Default remote eligible only public/synthetic or expressly AVIO-approved payloads under verified terms. Gemini free tier public/synthetic only per blueprint; Groq/OpenRouter free models also require privacy/terms check. Local fallback (Ollama or compatible runtime) for private tasks. Discover model list from official provider docs/API only; allowlist reviewed exact IDs, capability, cost classification and context length; refuse unknown pricing. Disable paid automatic routing. Per-tenant/global daily token/request budgets, concurrency and rate limits, circuit breaker, one bounded retry on safe read, then fallback or `UNAVAILABLE`. No rotating accounts to evade provider limits. If local unavailable, offer deterministic outputs or ask for manual review; never silently transmit PII.

```mermaid
flowchart TD
    A[Intent and data classification] --> B[Load minimal authorized snapshot]
    B --> C[Select skills and required tool schemas]
    C --> D[Hybrid retrieval and evidence ranking]
    D --> E[Deduplicate and externalize large tool outputs]
    E --> F[Separate immutable protected facts]
    F --> G[Count tokens for actual target model]
    G --> H{Fits budget?}
    H -->|No| I[Trim noncritical history or compress tested text]
    I --> G
    H -->|Yes| J[Choose allowed provider and bounded generation]
    J --> K[Schema, evidence and policy validation]
    K --> L[Write verified fact references and metrics]
```

Implement `ContextBuilder.build(intent, actor_scope, snapshot_version, model_id, budget)` returning `ContextBundle` with `protected_facts`, `evidence_refs`, `optional_text`, `allowed_tool_ids`, `token_estimate`, `budget`, `omissions`. Protected fields: exact values/units/currency, IDs, dates, negations, chemical restrictions, contraindications, scheme conditions, consent, approval payload, citations, uncertainty and quality. Serialize these losslessly with canonical JSON; never compress or summarize them via LLM. Large arrays/raster/forecast outputs in artifact storage with scoped references, counts, range and selected records. Model gets only necessary tool schema (progressive discovery from explicit allowlist). For prompt-only repetitive homogeneous rows benchmark TOON/CSV vs JSON with exact round-trip; keep external APIs/MCP JSON. LLMLingua-2 candidate only for noncritical narrative and after gold tests; if it drops facts disable. If protected facts alone exceed budget, split task or abstain; don't truncate protected facts. Count with model-specific tokenizer where available, use conservative estimate with provider actual usage reconciliation otherwise. Maintain output reserve, dynamic reasoning budget based on complexity, cap graph calls and repeated calls. Use stable prompt prefix for provider/local caching only where supported; provider cache terms reviewed. Exact cache keys include tenant/scope, normalized input, evidence/data/model/rule versions, locale and expiry. No semantic action/financial recommendation cache; optional public noncritical FAQ semantic cache after correctness/freshness test. Caching never bypasses fresh permission and consent check.

Memory layers: (a) durable verified farm DB is authority; (b) session checkpoint only necessary state; (c) opt-in user preferences with provenance/review and retention; (d) ephemeral graph scratch data; (e) immutable audit separate from memory. LangMem optional for preference extraction, not factual ledger. Summarize old conversation into references and user-confirmed facts; contradictions require clarification, revocation deletes/disables derived memory. Do not let prompt history override current snapshot. Production metrics: total prompt/output tokens, tokens per successful task, tool schemas loaded, retrieval tokens, calls, loop exits, cache hit, exact protected-field preservation, task success, cost classification, latency; compare uncompressed baseline on same test suite, report accuracy and tail latency. Suggested optimization gate: zero protected field changes, no safety regression, no critical task failure and measurable cost/latency benefit on target locale. Do not assert token saving percentages before experiment.

## 7.6 MCP tool contracts and custom server inventory

Implement one scoped MCP facade initially with logical namespaces below; split into separate servers only on isolation or partner needs. Official Python SDK pinned protocol revision; local stdio for developer-only read tools, authenticated approved streamable HTTP transport for deployed service if needed, follow actual pinned spec. No unauthenticated remote endpoint. Expose typed schemas and stable error codes, document descriptions and scopes. Discovery is curated by server registry and user scope, never arbitrary third-party server registration. Tool output treated as data (injection tests). Domain services also callable directly; do not add MCP round trips to every internal operation. Read operations have no side effects beyond logs/cache; write operations require app service policy. Every tool gets server-resolved actor/tenant, trace ID and validated arguments (never trust caller tenant). Response wrapper `status,data,evidence,as_of,expires_at,quality,errors,trace_id`; no raw private artifacts. Default 5–15s read deadline depending operation, bounded page size and output bytes, heavy tools return job IDs. Use exact units/versions.

| Namespace / logical server | Tools (arguments are IDs/types, not arbitrary commands) | Scope and behavior |
|---|---|---|
| `farm-state-mcp` | `get_farm_snapshot(farm_id, as_of)`, `list_observations(field_id, range, cursor)`, `preview_event(event)` | `farm:read`; preview validates no mutation; actual event through authenticated app API |
| `weather-geo-mcp` | `get_forecast(field_id, horizon)`, `get_field_indices(field_id, date_range)`, `get_warning_status(field_id)` | `farm:read`; freshness/resolution/coverage, no arbitrary file access |
| `market-mcp` | `get_mandi_prices(crop_id, market_id, dates, variety_id)`, `forecast_price(series_id,horizon,as_of)`, `get_harvest_options(decision_id)` | `market:read`; approved prediction only, no trade |
| `agronomy-mcp` | `retrieve_guidance(crop_id,stage,issue,region)`, `triage_image(artifact_id,crop_id)`, `run_crop_scenario(scenario_id)` | `farm:read` + job scope; reviewed evidence and supported crop; heavy job |
| `finance-mcp` | `get_margin(season_id,basis,as_of)`, `compare_margin(scenario_ids)`, `get_cashflow(season_id)` | `ledger:read`; deterministic exact amounts |
| `procurement-mcp` | `verify_label(product_id,crop_id,stage,as_of)`, `compare_quotes(rfq_id)`, `preview_rfq(request)`, `check_purchase(purchase_id)` | `purchase:read/preview`; no binding quote or order |
| `collective-mcp` | `get_group(group_id)`, `propose_collective_order(group_id,constraints)`, `list_offers(rfq_id)` | `collective:read/preview`; consent, k-minimum and anonymity; output allocation preview only |
| `schemes-mcp` | `find_schemes(state,crop_id)`, `evaluate_eligibility(scheme_version_id,facts)` | `schemes:read`; three-state rule evaluator, minimize facts |
| `prediction-mcp` | `get_prediction(entity_id,target,horizon,as_of)`, `get_model_support(crop_id,region)` | `prediction:read`; approved model and uncertainty/freshness |
| `optimization-mcp` | `compare_scenarios(farm_id,constraints,scenario_ids)`, `get_job_result(job_id)` | `simulation:preview`; no external action |
| `knowledge-mcp` | `search_evidence(query,crop_id,stage,region)`, `get_evidence(evidence_id)`, `get_cohort_estimate(estimate_id)` | scope-filtered evidence and reviewed estimates, no unrestricted corpus dumps |
| `document-mcp` | `extract_document(artifact_id,document_type)`, `get_extraction(job_id)` | tenant artifacts only, job-based, no arbitrary path |
| `farm-memory-mcp` | `get_preferences(farm_id)`, `get_confirmed_facts(farm_id,keys)` | explicit consent, no private cross-tenant memory; no direct overwrite |
| `execution-mcp` / `avio-integration-mcp` | `preview_action(action)`, `get_action_status(action_id)`, `execute_approved_action(action_id,approval_token)` | preview read-only; execute only authenticated authorized action worker or narrow human-authorized client, one-time token/hash, no agent-created approval |
| `outcomes-mcp` | `compare_baseline(season_id)`, `preview_outcome(action_id,evidence_ids)`, `record_verified_outcome(action_id,evidence_ids)` | read/preview; write restricted verified reviewer, idempotent evidence and audit |

Expose execution write tool disabled by default and only after authorized partner integration. The LLM-facing registry should normally omit execution tools; it can create preview and return an approval request. Approval UI/API issues secure token after authenticated confirmation; token not model context. Verify issuer/audience/token validity, server-side scopes, ownership, consent, payload hash, expiry/revision, idempotency, output safety. MCP is not a security boundary on its own. Tests: schema mismatch, wrong tenant, unknown tool, excessive output, injection in document, forged approval, replay, expired token, cancelled consent, quota, timeouts and sanitized errors. If coding environment already has GitHub/docs/database MCP, use read-only scoped sandbox after explicit permission; no production DB MCP with write access. A2A/AG-UI are optional, not dependencies.

---

# 8. Feature-level implementation instructions

Implement these use cases through application services and typed domain functions. Each must have a `docs/features/Fxx.md`, migrations, routes, service contracts, agent mapping, tests and traceability. Treat examples as test fixtures; no field-tested claim. Every result includes evidence, as-of date, support, quality, uncertainty when applicable, and clear next action. A feature can expose partial results if missing inputs do not alter their validity; otherwise return `UNKNOWN` and missing inputs. Do not make up a plausible answer to satisfy the interface.

## F01 — Living Farm Digital Twin

**Problem:** fragmented records, generic advice, inability to understand farm-specific cost, crop progress, soil or water constraints. **Function:** versioned, evidence-backed state projection of field/season, not a perfect physical replica. **Dependencies:** C01/C02/C04/C06, A01/A03/A04; Postgres/PostGIS, event log, Polars for batch backfill, weather/soil/satellite adapters. **Endpoints:** farm/field/season, events, snapshot, observations, margin, weather and geo in §5.

### Implement in order

1. Create farm and field after authenticated consent. Accept valid GeoJSON polygon or documented manual area if no boundary; validate CRS, coordinates, ring closure, intersections, size and area. Never infer actual address or exact farm location from generic district. If manual area differs materially from polygon, store both and request review. Geometry revisions must not silently change prior seasons or historic satellite computations. Bind each seasonal snapshot to a geometry version.
2. Register crop/variety using reviewed aliases and supported matrix; sowing/transplant date, cropping system, irrigation type, expected stage window, soil sample date/depth, farmer budget, current inventory, labor/water constraints and accounting basis. Required fields depend on task. No fake default crop/soil/water. Stage from reported observation or validated phenology estimate marked as such; confirmed newer measured stage takes precedence. Calendar uses local crop and region, not global fixed days. Don't assume all fields plant same crop; aggregate by season/crop/area.
3. Define events `FIELD_GEOMETRY_VERSIONED`, `SEASON_STARTED`, `OBSERVATION_RECORDED`, `SOIL_SAMPLE_VERIFIED`, `IRRIGATION_RECORDED`, `INPUT_APPLIED`, `EXPENSE_POSTED`, `SALE_POSTED`, `WEATHER_UPDATED`, `FIELD_INDEX_UPDATED`, `CONSTRAINT_UPDATED`, `OUTCOME_VERIFIED`, `EVENT_CORRECTED`, `SEASON_CLOSED`. Events have ID, actor, sequence, effective time, recorded time, source, payload schema and idempotency key. Authorize and persist event + outbox transactionally. Correct via append correction/reversal, not edit history.
4. Project by farm partition and monotonic revision. Rebuild deterministically from ordered events; late event uses effective time and supersession rules; trigger replay from affected checkpoint. Snapshot holds last observation by type with quality and time, field geometry revision, season info, cumulative cost, committed cash, inventory, source version references, constraints, forecast refs and missing/stale flags. Avoid summing planned and actual expenditures twice. Verified observation never replaced by unverified estimate; a later unverified report shown separately. Use append-only projection history for as-of queries. Cache by tenant/farm/revision and permission; on event publish invalidate. Concurrency: optimistic version conflict returns 409; retry projection deterministically, not user action.
5. Derive personal schedule from reviewed crop stage calendar and actual observations, weather validity and resource constraints. Schedule item `{activity, earliest, latest, evidence, prerequisites, status, source_version}`; only reviewed agronomy task templates, no invented dosage. Proposed actions not executed. When weather/crop stage changes recalculate affected items, mark obsolete versions. Query twin independent of LLM. Map farmer-friendly summary to locale through deterministic money/unit formatting. Show actual vs estimated yield, costs and last observation. Request measurement or expert review when necessary.

```mermaid
flowchart LR
    Event[Validated farm event] --> Ledger[(Immutable event log)]
    Ledger --> Project[Incremental projector]
    Project --> Snap[(Versioned snapshot)]
    Snap --> Plan[Personalized schedule and margin]
    Snap --> Forecast[Point-in-time feature builder]
    Forecast --> Predict[Approved predictions]
    Predict --> Ref[Snapshot prediction references]
```

### Acceptance tests

- `F01-T01`: same expense event submitted twice with same key returns same record; ₹1,500 recorded once. Same key different payload 409. Concurrent event updates do not lose one event.
- `F01-T02`: farmer reports 2 acres; canonical area 0.80937128448 ha. Invalid self-intersecting polygon rejected; changing polygon after season does not change old snapshot/indices.
- `F01-T03`: soil lab result verified on day 5; older/lower quality estimate arrives on day 8; verified state not overwritten. As-of day 4 excludes unavailable data. Rebuild equals incremental state hash.
- `F01-T04`: paddy in two fields with different sowing dates produces different stage/schedule references; unsupported variety shows unknown, not generic estimated maturity labeled actual.
- `F01-T05`: cloud masked indices or expired weather are visibly stale/unknown. No claim of precise field-level rainfall from coarse grid. Two tenants with same local farm name cannot access each other's records.
- `F01-T06`: offline event sync with stale revision returns conflict for field edit; append-only observations with independent keys merge when valid. Revocation blocks future collection/processing for that purpose.

## F02 — AI Alternative Future Simulator

**Problem:** farmers invest without understanding alternatives, downside or constraints. **Function:** simulate feasible what-if scenarios before spending. **Dependencies:** F01, C02/C05/C07, F04 forecasts; A03/A07, DSSAT candidate, NumPy/SciPy, OR-Tools/HiGHS. **Output:** versioned comparison, distribution of yield/revenue/cost/margin, downside and feasible recommendations; not a guaranteed outcome.

### Inputs and algorithm

- `ScenarioRequest`: farm snapshot ID, season, crop/variety and verified field facts, proposed action IDs from reviewed catalog, baseline/current management, time horizon, budget, liquidity schedule, water/labor constraints, risk preference (reviewed default, configurable), weather ensemble/forecast, price distribution, cost/quote versions and simulation mode. If necessary input missing, ask for it; allow financial-only comparisons if no scientific estimate, label yield assumed not predicted. Never simulate unapproved chemical application or invent a valid treatment.
- Build baseline `NO_CHANGE` and reviewed alternatives e.g. maintain existing management, delay purchase, compare verified supplier, change sale timing within maturity/safety constraints. Agronomist defines admissible management scenarios/cultivar parameters. Crop simulator chooses appropriate model supported by crop and geography; calibrate with local trials, separate held-out trials/seasons. DSSAT wrapper creates isolated job directory, versioned input files, safe invocation without shell injection, resource/time limit and parses documented outputs with units. Store input/output hashes and model parameters; validate yield/phenology plausibility. Reject unsupported cultivar or poor calibration for personalized claim. PCSE/WOFOST/CGIAR only as evaluated alternative. Do not create arbitrary yield response curves to make simulation look working.
- Deterministic accounting kernel (C02): `gross_sale = quantity_kg × price_INR_per_kg`; net sales subtract directly attributable sale logistics/storage/market fees once. `net_margin = net_sales + realized eligible other revenue - production_costs - finance_costs` (subtract costs not already in net sales). Forecast projected subsidy only with separately stated probability/assumption, never count unapproved benefit as realized cash. Define cash basis vs economic including opportunity cost/noncash explicitly, never mix. Track upfront and dated inflows/outflows, working capital and commitments, cash balance by date. For scenario decisions sunk costs common to all can be omitted from incremental comparison but displayed full-season basis separately. Revenue must reflect saleable quantity/grade, not total biological yield.
- Build probabilistic samples for weather, yield, price, input price, spoilage and delays using calibrated residual/ensemble distributions. Preserve cross-variable and temporal dependencies where evidence supports (block bootstrap, joint model or documented sensitivity scenarios); do not multiply independent marginal quantiles and call result calibrated. Use seeded generator and common random numbers across alternatives for paired comparison. Start ~1,000 draws, convergence test on quantiles/CVaR and time budget; choose appropriate sample size, report Monte Carlo error. Never show narrow interval without validation. If correlations unknown run explicit sensitivity grid and label assumption. Yield cannot be negative; use valid support or reviewed model transformation, not hide errors via clipping. Record each sample's dated cashflow; evaluate cash deficit probability, feasible water/labor/land, label and calendar restrictions.
- Rank feasible alternatives by expected net margin minus `lambda × CVaR_alpha(loss)` (loss convention `baseline_margin - scenario_margin` or absolute shortfall, choose and document; default proposed alpha=.95). CVaR = mean worst `(1-alpha)` tail loss with correct fractional boundary/ties. Also return P10/P50/P90 margin, probability worse than baseline, probability of liquidity breach and break-even; risk aversion configurable with stakeholder approval. Feasibility: hard safety, consent, resources and crop calendar; liquidity limits and approved downside thresholds enforced. Use enumeration for few alternatives, OR-Tools/HiGHS for discrete/linear allocation with scaled integer/Decimal constraints as applicable; ensure solver status and feasibility, no optimum claim on timeout. Recheck candidate exact business constraints independently. Always return no-change alternative when valid; if all infeasible, explain constraints, no fabricated solution.
- Persist `ScenarioRun` with model, policy, data, seed, solver status/gap, baseline hash and expiry. Explain biggest uncertainty/drivers using paired sensitivities, not model hallucination. Async job, cache identical authorized scenario requests by snapshot/constraint/model versions, invalidate upon new material evidence; progress real stage counts. Preview actionable choice through F10 only.

```mermaid
flowchart TD
    A[Freeze snapshot and model versions] --> B[Build baseline and approved alternatives]
    B --> C[Hard feasibility checks]
    C --> D[Crop science plus price and cost distributions]
    D --> E[Paired Monte Carlo cashflows]
    E --> F[Expected margin CVaR liquidity and sensitivity]
    F --> G[Optimize feasible choices and independent recheck]
    G --> H[Decision record and explanation]
```

### Acceptance tests

- `F02-T01`: synthetic option A yields 2,000 kg × ₹25 = ₹50,000; production ₹20,000, logistics ₹3,000, finance ₹2,000 → ₹25,000. B same yield × ₹26, production ₹22,000, logistics ₹4,000, finance ₹2,000 → ₹24,000. A wins expected deterministic margin, even though B price higher. Paise exact.
- `F02-T02`: higher expected return with cash deficit beyond approved limit rejected or marked infeasible; no recommendation for impossible water supply or unsupported stage. Baseline shown, not hidden.
- `F02-T03`: controlled equal alternatives yield zero paired incremental effect, seeded replay identical within documented numeric tolerance; toy four losses [0,10,20,30], CVaR at 0.75 = 30 (equal weights).
- `F02-T04`: unknown cultivar or absent weather yields scientific `UNSUPPORTED`/`UNKNOWN`; explicitly assumed yield scenario still useful if user approves assumption; no fabricated model output. Simulator crash/timeout returns typed job failure and safe partial output.
- `F02-T05`: validate DSSAT yield and phenology against locally held-out field trials; pre-register bias, MAE, interval and calibration requirements with agronomist. Compare baseline; do not promote if unacceptable. Solver optimum verified against brute force toy case. Repeated request cache expires on data/model change.

## F03 — AI Agricultural Purchase Firewall

**Problem:** unsuitable products, overpriced inputs, duplicate purchases, inaccurate bills and unsafe recommendations. **Function:** evidence-backed pre-purchase check and quote comparison, not an authenticity guarantee. **Dependencies:** F01, F02, C02/C03/C06, A06/A02/A03; PaddleOCR/Docling, PPQS/CIBRC official reviewed rules, AVIO catalog and verified offers.

### Implementation

1. Request product barcode/ID or artifact, crop/stage/issue, requested quantity and unit, proposed price, vendor and date, relevant inventory and known applications. User may enter manually. OCR extracts candidates, confidence, source image coordinates; validate digits, decimal separator, package size, line totals, batch/expiry if visible. Preserve raw text; confirm uncertain fields before using price or label. OCR text is not proof of identity/authenticity. Match exact catalog identity, formulation/concentration and verified registration/label version using normalized names/aliases plus deterministic checks; fuzzy match only candidate requiring confirmation. Do not infer chemical identity from a similar brand or image alone.
2. For regulated inputs retrieve current reviewed label rules and official status, exact crop/use/stage, restrictions, expiry/withdrawal and required facts. Rule engine `ALLOW`, `DENY`, `UNKNOWN`, `REVIEW_REQUIRED` per rule, overall deny if prohibited, unknown if decisive identity/evidence missing, review if expert required. Never recommend unverified chemicals or generate dosages. Label OCR alone not authority. Where agronomic decision high risk, require expert review and direct official evidence; do not automatically prescribe pesticides. Nonregulated purchases still check suitability, unit, quality and need against reviewed plan.
3. Need check: compare approved planned requirement, existing usable inventory, prior confirmed purchases/applications, availability and season/time. Compute `additional_need = max(0, approved_requirement - usable_on_hand - already_committed)` in matching units only. Do not infer requirement from unsafe dosage or automatically reduce agronomic need because a budget is small. Unknown plan = cannot assess necessity. For duplicate, flag rather than assume fraud. Use farmer confirmation for unverified past purchases. Avoid mixing product and active ingredient quantities.
4. Normalize quotes by exact product/grade/package, delivered quantity, taxes, discounts, transport, fees, expiry, supplier verification and payment terms. `delivered_unit_cost = total_delivered_cost / verified_quantity`. Use robust comparable cohort statistics (median, IQR/MAD, minimum sample and freshness) for price outlier flags. No comparisons across different formulations, crop grade, package unit or date unless explicitly normalized and justified. An anomaly means review, not fraud. Include minimum order, delivery, quality, availability, expiry and vendor reliability; unknown information explicit. Only compare actual current offers or clearly historical observed prices; never invent supplier offers or discounts. Alternative purchase from verified catalog can be presented without binding price if quote absent, no cost savings guarantee.
5. Check cost against approved budget/cashflow and scenario effect if evidence. Decision result: `BLOCKED_RESTRICTION`, `UNKNOWN_IDENTITY`, `INSUFFICIENT_EVIDENCE`, `REVIEW_REQUIRED`, `PRICE_ALERT`, `POTENTIALLY_DUPLICATE`, `PASS_CHECKS` with multiple reasons; PASS not authenticity or agronomy guarantee. A hard restriction cannot be bypassed by user approval. Unknown authenticity unless verified supply-chain evidence. If purchase permitted, return F10 preview; no automatic cart/order. Persist quote and label versions, evidence, reviewed rule trace, action alternatives and expiry.

### Acceptance tests

- `F03-T01`: same verified product 500 g for ₹300 vs 1 kg for ₹550 with zero other fees yields ₹600/kg vs ₹550/kg, not comparing pack price; 1 kg with ₹100 delivery costs ₹650/kg and loses. Reject zero/missing net weight.
- `F03-T02`: OCR reads 500 g as 500 kg or ₹350 as ₹3,500; range/line checks mark uncertain and require confirmation. Invoice repeated hash or same supplier invoice number/line flagged, not posted twice. Fake label text cannot override verified registration.
- `F03-T03`: crop mismatch, expired/withdrawn rule and unknown registration prevent purchase approval; stale evidence requires review. No chemical rate generated by model. Product name similarity not enough.
- `F03-T04`: already have sufficient verified compatible inventory, flag unnecessary purchase; unknown inventory = unknown need, not zero. Price anomaly based on insufficient comparable sample not flagged as fact.
- `F03-T05`: quotes expired after preview invalidate approval; supplier response missing doesn't fabricate price. Test against annotated redacted receipts and labels; exact money/unit/product identity precision gates §10/13.

## F04 — Market Intelligence & Harvest Timing Optimizer

**Problem:** farmers see headline mandi prices but lose profits to transport, grade, spoilage, storage or cash needs. **Function:** rank feasible net realizable proceeds for selling/harvesting time and market. **Dependencies:** C04/C05, F01/F02, A05/A04/A03; AGMARKNET/OGD, authorized e-NAM/AVIO market data, forecast model M01, logistics quotes/optional OSRM.

### Implementation

1. Query actual market prices by canonical commodity, variety, grade if available, date, market and source. Show min/max/modal distinctly; do not claim modal as confirmed personal sale. Retrieve latest approved forecast for horizons (proposed 1/3/7/14 days as supported; never forecast beyond evaluated horizon) with issue time, P10/P50/P90, support and backtest. If market closed, stale series or sparse data, flag and return last observation with date, not a current price. Use only authorized actual bids as executable offers.
2. Determine harvest maturity and safe harvest window from verified stage and reviewed agronomy; do not optimize delay outside safe window. Enumerate options `(harvest_date, sale_date, market, transport_mode, storage_option, grade)` under quantity, buyer/market availability, transport lead time, capacity, labor/water, weather risk, storage feasibility and cash due dates. Use verified route/transport quote or explicit user assumption (straight-line distance not road time). No assumed storage if unavailable. Distinguish harvesting later vs harvesting now and storing.
3. For each option sample yield/saleable kg, grade distribution, price distribution, spoilage and storage losses using validated model or reviewed explicit assumptions. `net_proceeds = saleable_kg × realized_price - transport - loading - storage - market fees - grade-related adjustments not already in price - other incremental costs`. Avoid counting grade discounts twice and subtracting lost mass twice. For cashflow/season profit include production and finance where appropriate; for sale choice sunk production common. Account for fees percentage and flat costs, quantity and weight unit conversions. Track net proceeds quantiles and worst-case loss, liquidity/required sale date. If price forecasts and quantity dependent, sample joint or documented sensitivity.
4. Filter infeasible options, compare baseline sell-now, rank risk-adjusted net and show opportunity cost of delay. Explain what drives recommendation and whether current bids or predictions. Return multiple feasible alternatives and missing assumptions; never guarantee price or tell user to sell at a particular market solely on model point forecast. Farmer confirms via F10 if actual partner action available. Store decision expiry and version. Async compute if many markets, precompute forecasts/market summaries to reduce latency.

### Acceptance tests

- `F04-T01`: 1,000 kg market A ₹25/kg minus ₹1,000 logistics = ₹24,000; B ₹27/kg minus ₹4,000 = ₹23,000. Rank A. If A fee ₹500, ₹23,500 still wins. Correct units for ₹2,500/quintal.
- `F04-T02`: wait option predicted ₹30/kg but 10% spoilage of 1,000 kg gives 900 kg × ₹30 minus ₹3,000 storage = ₹24,000 before other fees; never multiply full kg. No delay beyond maturity/cash deadline. Unknown spoilage use explicit range or abstain, not zero.
- `F04-T03`: missing arrivals/grade not silently imputed into actual quote; sparse series returns baseline/unknown as validated. Forecast publication time later than decision excluded. Compare rolling out-of-time backtests and interval coverage by market/horizon.
- `F04-T04`: expired bid invalidated, no execution on forecast alone; partner outage leaves read-only comparisons functional. Show source date and uncertainty in Telugu without changing units.

## F05 — Autonomous Farmer Collective Intelligence

**Problem:** fragmented small orders and weak bargaining power, high logistics cost. **Function:** opt-in demand aggregation, anonymous RFQ matching, bounded negotiation assistance and equitable individual allocations. **Dependencies:** F03/F10, A08/A06/A03; PostgreSQL/PostGIS, OR-Tools CP-SAT (integer scale), real authorized supplier offers. No collusion or deceptive bargaining; AVIO/legal review of procurement, data and supplier terms.

### Implementation

1. Farmer opts into purpose-specific group participation; record exact requested product/acceptable verified substitutes, unit/quantity, delivery cluster/time window, max delivered cost, constraints, expiry and consent. Product substitutes require independent suitability and individual approval. Do not include people who did not opt in or reveal exact farm locations/identities to other members. Withdrawal before binding commitment removes intent and recomputes preview. After commitment follow agreed cancellation terms, do not hide obligation.
2. Match compatible intents by canonical product/version, crop/stage where needed, delivery cluster radius or route suitability, date overlap, cap and verified rules. Use PostGIS indexed proximity and privacy-safe coarse aggregation. Minimum cohort size configurable, proposed >=5 for shared analytics; small groups may operate private individual RFQ only when consent/terms allow; no disclosure of another person's price cap. Aggregate quantities and constraints, not PII. Create group revision and RFQ preview with quantity, delivery range, quality, required validity and terms. No automatic supplier message before authorized approval.
3. Authorized adapter sends RFQ only after scoped approval for recipient/data, using F10. Receive real supplier offers with unit price/tier, min/max order, package integer constraints, delivery cost/capacity/date, validity, tax, verified product and quality terms. No model invented offers; test sandbox labeled synthetic. Negotiation agent may draft truthful counteroffer within approved bounds, max rounds/deadline configurable, cannot misrepresent demand, competitor quotes or accept binding terms. Every outbound message requires exact preview/approval unless separately authorized narrow nonbinding workflow explicitly approved. Never expose member budget or PII without consent.
4. Optimize allocation: decision variables `x_ij` package count/quantity for farmer i from offer j, binary supplier activation `y_j`. Constraints each farmer's requested qty or explicit partial-fill preference, package sizes, supplier min/max, capacity, compatible product, delivery overlap, consent, cap per farmer, delivery and fairness allocation; no unapproved substitution or excess purchase. Objective minimize total delivered cost including fixed/shared shipping and risk/quality constraints. Allocate shared fees via reviewed deterministic rule (proportional weight/quantity or disclosed fixed share); integer paise residual distributed deterministically so sum individual cost equals group invoice. Baseline individual feasible delivered quote; compare savings only if real baseline same terms/time. No guarantee of discount. If infeasible, show reason and revised options, not silently allocate wrong product. Solver returns status/gap, verify exact constraints post-solve.
5. Individual member receives preview of own quantity, price, taxes/fees, supplier, delivery, cancellation and group dependencies. All necessary approvals bound to current offer/group revision before order. A member refusal/expiry triggers recomputation and new previews for affected members, no blanket binding. F10 handles approved execution and reconciliation; record partial fulfillment, refunds and outcome. Avoid autonomous payment. Audit allocation rationale and consent.

### Acceptance tests

- `F05-T01`: 3 synthetic requests 10/20/30 units total 60, approved min 50, price ₹100/unit, shared delivery ₹600 split 100/200/300; totals ₹1,100/2,200/3,300 = ₹6,600. If third withdraws preapproval, 30 < 50 infeasible; no ghost order. Use this toy in private test despite analytics k threshold.
- `F05-T02`: cheapest supplier violates one farmer's cap or date, solver either selects feasible alternative or reports infeasible; compare brute force toy objective. Odd paise residual exactly reconciles. No fractional package when integer required.
- `F05-T03`: offer expiry, rule change or group revision invalidates approvals; one member cannot approve for others. Supplier sees only approved aggregate data. Group matching tenant/consent policy tested against inference and malicious queries.
- `F05-T04`: counteroffer references real offer only, no autonomous binding and no invented response; duplicate external callback deduped; partial shipment/reconciliation reflected in ledger once.

## F06 — Causal Farmer Knowledge Network

**Problem:** advice based on anecdotes or correlations often fails when transferred to different farms. **Function:** evidence graph and reviewed estimates of which interventions plausibly improve outcomes for comparable farms; protects privacy and avoids overclaim. **Dependencies:** F01/F07, C03/C05, A09/A02; Postgres typed knowledge edges, DoWhy/EconML offline, agronomist/statistician review.

### Implementation

1. Ingest reviewed official guidance, experimental studies and consented de-identified outcome data. Store intervention definition (timing, management, approved scope), treatment/exposure assignment, outcome (e.g. net margin/ha, yield kg/ha), pre-treatment covariates, population, crop/region/season, measurement dates, missingness, adverse outcomes and evidence tier. Include untreated/no-action outcomes when available; not only successful stories. Knowledge graph and retrieval §7.4. Distinguish evidence from farmer report, observational association, adjusted estimate, quasi-experimental/trial evidence. No automatic universal practice or dosage from graph traversal.
2. For an intervention pre-specify research question, time zero, eligibility, treatment/control, outcome window, estimand (ATE/ATT or CATE if adequately powered), DAG and measured confounders (pre-treatment soil, water, crop variety, stage, farm resources, region/season/weather, baseline productivity, selection factors). Avoid post-treatment mediators and colliders unless method requires appropriate design. Check data rights, missingness, sample size/power, selection bias, interference/spillovers, positivity/overlap and consistency. If unsupported, return descriptive comparison with explicit confounding or `INSUFFICIENT_EVIDENCE`, not causal claim.
3. Offline estimate using matching/weighting or doubly robust estimator as justified; propensity model and outcome model with cross-fitting, grouped folds by farm/season, no future or same-farm leakage. Assess overlap, effective sample size, covariate balance standardized mean differences (proposed abs SMD <0.1 where appropriate), extreme weights; pre-specify trimming and target population changes. Robust clustered bootstrap or appropriate confidence intervals, sensitivity to unobserved confounding, placebo/negative control where valid, multiple testing control for many interventions. DoWhy identifies assumptions and refuters, EconML only if suitable heterogeneity data. Report design limitations, interval and evidence quality; observational estimates remain assumption-dependent. Never claim causal effect solely because library returns value.
4. Version `CohortEstimate` with cohort definition, sample size/ESS, covariates, estimand, method, balance/overlap diagnostics, interval, data/version, reviewer, expiry and applicability. Suppress small or rare groups and sensitive attributes, avoid exposing raw individual records. Enforce purpose consent, aggregation across tenants only where explicitly authorized, prevent differencing attacks by query restrictions and stable cohorts. Minimum cohort privacy threshold proposed 5, statistical threshold typically higher determined by study design; privacy threshold alone not evidence sufficiency.
5. Runtime reads approved aggregate estimates only, matches current farm eligibility and context, explains applicability and limitations; no online causal training per chat. Compare to official agronomy safety and simulation constraints, recommendation only if evidence supports and review passes. New outcomes trigger data quality/drift review, not direct self-training. Provide citations and alternate explanations.

### Acceptance tests

- `F06-T01`: synthetic confounded scenario high-water farms adopt intervention and yield more; raw difference is not causal. Simulated known ground truth after measured adjustment recovers within predeclared tolerance and interval coverage; missing confounder triggers limitations rather than certainty.
- `F06-T02`: no treatment/control overlap, tiny cohort, rare identity or wrong crop/region => suppress/unknown, no reidentification. Withdrawn consent prevents future cohort use per policy.
- `F06-T03`: post-treatment feature deliberately inserted detected by feature schema/time validation; no future leakage. Conflicting trial vs observational evidence shown with tiers and applicability. Causal promotion requires reviewer sign-off, not a single metric.

## F07 — AI Profit Attribution & Verification

**Problem:** farmers cannot distinguish actual profit, projected benefit and claimed AI savings; invoices may be duplicated or inaccurate. **Function:** verified ledger, outcome linking and honest benefit measurement. **Dependencies:** C02/C06, F01/F02/F10, A12/A03; OCR, immutable evidence/ledger, statistical methods F06.

### Implementation

1. Capture receipt, actual input use, labor, irrigation, harvest, net weight/grade, sales, fees, transport, finance and authorized realized benefits. Validate evidence identity, supplier, date, line/total arithmetic and duplicates. OCR creates draft with uncertainty; user/reviewer confirms exact fields and source; evidence can be `REPORTED` or `VERIFIED`, not interchangeable. For cash ledger post only actual flows; committed/projected amounts separate. Corrections reverse posted record with reference and new record; do not mutate. Dedupe by document hash, supplier invoice ID, line/transaction reference and idempotency key with review for legitimate similar purchases. Partial deliveries/refunds reconcile actual amounts and inventory.
2. Compute season totals with documented categories and no double counting. `cash_net = realized_receipts - actual_cash_outflows`; `economic_net = recognized_net_revenue - economic_costs` including approved noncash categories. Distinguish land rent/owned opportunity cost, depreciation, unpaid labor, loans (principal financing flow vs interest cost), subsidy eligibility vs received, taxes/fees and refunds. Confirm accounting policy; don't mix loan disbursement with farm revenue. Report missing items and coverage; incomplete ledger cannot be claimed complete profit. Report area-normalized results only if reliable area.
3. Before recommendation freeze baseline snapshot/plan, assumptions, prices, predicted quantities, comparable offer(s) and decision ID. After execution/outcome, link verified receipts/actuals. **Measured actuals** = verified cash/revenue/cost; **direct measured price savings** = same product/quantity/time/quality/terms comparable baseline delivered quote minus actual delivered cost, only when baseline real and comparable; otherwise estimated. **Projected/estimated incremental benefit** = counterfactual alternative net minus baseline or actual minus modeled counterfactual with interval and method. **Observed change vs prior season** descriptive, not causal. Do not sum overlapping benefits across decisions; define attribution groups and interaction terms or report unallocated change. Losses negative, not clipped. Use F06 for causal claims only with study design; no claim platform caused profit improvement from before/after alone.
4. Output waterfall categories, actual vs reported vs modeled, baseline version, coverage, interval, evidence, limitations and reconciliation status. Use signed amounts/integer paise and clear labels. Evaluate observed prediction vs actual aligned by horizon and definition (gross yield vs saleable, forecast market vs actual farm price not directly same); feed drift report, reviewed retraining only. Learning loop versioned, auditable and rollback; no automatic model update from a single user report. Expose summary read only to authorized user; aggregate AVIO KPI only consented/deidentified and reviewed.

### Acceptance tests

- `F07-T01`: synthetic realized sales ₹80,000, inputs ₹20,000, labor ₹10,000, irrigation ₹5,000, transport ₹6,000, interest ₹4,000 → net ₹35,000. ₹10,000 unreceived subsidy excluded; loan principal not revenue; transport not subtracted twice. Reversal of ₹1,000 cost increases net ₹1,000 exactly.
- `F07-T02`: actual ₹4,800 vs real comparable baseline ₹5,000 → direct savings ₹200; modeled baseline yields estimated only; another overlapping decision cannot claim same ₹200 twice. Negative savings displayed. Partial sale not full-season profit.
- `F07-T03`: duplicate receipt/outcome callback posts once; unverified OCR remains draft; refund correctly reverses amount; incomplete ledger flagged. Reproducible from evidence and versions after replay.
- `F07-T04`: farmer outcome different from predicted interval logged, no overwrite old prediction. Do not mark attribution verified without evidence; verify consent, deletion/retention and audit access.

## F08 — Regional Crop Oversupply Intelligence

**Problem:** simultaneous planting and concentrated harvests can depress prices; farmers lack early regional visibility. **Function:** forecast harvest pressure and possible oversupply/shortage relative to validated demand/arrival proxies, not exact demand or guaranteed prices. **Dependencies:** C04/C05/C06, F04/F01 (only consented aggregate data), A13; DES/official area production yield, satellite coverage, weather, mandi arrivals, statistical/ML models and hierarchy reconciliation.

### Implementation

1. Define geographic hierarchy with versioned district/state/market catchment (market catchment not identical to district; document mapping). Crop, variety if data allows, season and harvest week. Use official area/production/yield and publication lag; optionally approved satellite acreage classifier only with geographically validated labels. Never extrapolate individual fields into district totals from biased AVIO sample without sampling/weighting/uncertainty. Use consented aggregates as covariates if representative and approved. Historical district boundary changes harmonized or series separated. Track acreage forecast distribution and source coverage.
2. Estimate yield distribution M02 by district/season with weather, soil and remote sensing features available at cutoff. Estimate harvest distribution over weeks from crop calendar, sowing windows, verified phenology and uncertainty. Ensure weights sum to one for supported area/time horizon; explicit out-of-window mass. `production = area_ha × yield_kg_per_ha`; `harvest_week = production × harvest_fraction_week`; model area/yield dependence if known. Hierarchical forecast reconciliation ensures district sums align state total, nonnegative; use coherent sample aggregation not sum quantiles; preserve uncertainty. Avoid interpreting production as arrivals (home use, storage, multiple markets, losses). Model observed arrivals with historical share/lag only with evidence.
3. Demand is often unavailable. If verified buyer/market demand data present, model actual demand separately with units/horizon. Otherwise compare expected harvest/arrivals with historical same-season arrivals/market capacity proxies, document proxy definition and limitations. Define pressure ratio `expected_arrival / valid_reference_arrival` if denominator >0 and sufficiently supported. Use historical percentile/anomaly and probability of exceeding reviewed threshold, e.g. upper-tail pressure vs historical seasonal reference; calibrate threshold against held-out market outcomes and avoid claiming causal price crash. No missing reference treated as zero. Price signals alone cannot estimate actual demand. Output `HIGH_PRESSURE`, `NORMAL_RANGE`, `LOW_PRESSURE`, `INSUFFICIENT_EVIDENCE` with interval, probability and coverage, and state `DEMAND_UNKNOWN` when applicable.
4. Recommend informed options (compare planting alternatives through F02, stagger harvest only safe, explore verified markets F04). No mass planting prescription based solely on forecast; avoid coordinated actions that amplify shortage/oversupply. Recompute on official/satellite update, store version and release date; scheduled jobs, regional cache. Explain time lag and forecast support, no exact field-level inference.

### Acceptance tests

- `F08-T01`: synthetic area 1,000 ha × yield 4,000 kg/ha = 4,000,000 kg. Harvest fractions .25/.50/.25 → 1/2/1 million kg; district totals sum state sample-wise. Not all is market arrival. Missing demand/arrivals => pressure proxy insufficient, no invented actual shortage.
- `F08-T02`: known valid reference arrivals 100 t/week, forecast 150 t/week gives ratio 1.5 (not automatically high until calibrated rule); zero denominator unknown. Crop calendars/weather shifts update week weights correctly. Boundary revision and publication time prevent leakage.
- `F08-T03`: held-out district/season tests against later official releases and actual arrivals; evaluate calibration, bias, false high-pressure alerts, support and uncertainty. Sparse/biased sampling prevents regional claim. No private field disclosure in aggregate.

## F09 — Voice-First Personal Farm Manager

**Problem:** literacy, language, digital and information barriers; farmers need context-aware help with photos, voice and simple text. **Function:** safe multilingual entry point into all verified services, not a free-form unsupported agronomy oracle. **Dependencies:** A00–A15, C03/C06/C09, F01; Telugu first, Hindi/English; ASR/VAD/translation/TTS, local retrieval, crop vision/OCR and provider policy.

### Implementation

1. Create authorized conversation with preferred locale, farm scope, retention/voice consent. Ingest audio/text/image via secure bounded upload; text and voice may code-switch. VAD and segment ASR (faster-whisper or IndicConformer champion) preserve word/segment time, confidence proxy and detected language; confirm critical quantities, units, dates, crop/product identity, negations, names and recipient. Do not infer transcript certainty from model probability alone. Offer text/manual entry and repeat request for noisy audio. Keep raw voice only per consent/retention. Images route by intent: crop triage, receipt OCR, document or unknown; user confirms if ambiguous. No PII forwarded to unapproved providers.
2. Intent classification and entity resolution: farm/field/season, crop aliases, localized numbers/unit lexicon (Telugu/Hindi/English), time expression anchored to local date, ambiguous “bag/acre/yesterday” clarified. Use deterministic number parsing and canonical display. Distinguish “spent” from “planning to spend”, “don't buy” from “buy”; never commit based on transcript alone. Typed known facts, missing fields and source. Read-only answers directly from domain services when possible. Route evidence questions to A02/C03; prediction to C05; purchase/market/scheme to corresponding feature.
3. Crop vision returns quality, supported class candidates and abstention; pair with crop stage, field conditions and expert-reviewed guidance. No single image diagnosis guarantee; ask additional photo/field observations, distinguish pests/disease/abiotic stress and unknown; escalate high-risk or uncertain treatment. Never generate pesticide dosage or unsafe action from image. OCR confirms monetary/label fields before recording. Personal farm schedule F01, use time/constraints; notifications only opt-in, actual trigger and quiet hours, avoid excessive alerts; no unsupported warning.
4. Response template: answer/decision status, why, evidence date/source, uncertainty/missing facts, recommended next safe step, action preview if requested. Locale rendering uses protected structured numbers/units, translate noncritical narrative via tested IndicTrans2 or approved model, validate critical fact parity (including negation and conditions). TTS from validated final text, pronounce INR and units correctly, use licensed model candidate chosen after native speaker evaluation. If translation fails return original verified text plus notice/ask clarification rather than change meaning. SSE validated chunks; no raw speculative stream for high-stakes facts. Voice approvals use authenticated confirmation UI or authorized secure flow, never speech alone by default.
5. Session memory retrieves consented preferences and latest verified farm state, not full chats; follow §7.5. Offline mode can store drafts and show last sync timestamp; no false live prediction or external action offline. Track task success, Telugu ASR WER/CER and critical entity exact match, translation/answer correctness, citations, tool success and latency. Human Telugu speakers evaluate regional dialects, noisy farms, code-switching, literacy and listening comprehension.

### Acceptance tests

- `F09-T01`: Telugu/English mixed request asking total paddy expenses returns exact ledger total, no extra LLM for typed fast path. Wrong farm ambiguity asks clarification; another tenant denied.
- `F09-T02`: noisy audio with “fifteen” vs “fifty” uncertain → confirm, no purchase. Negation must remain negative after translation. Unit phrase “one bag” no assumed kg. TTS uses validated value.
- `F09-T03`: blurred plant photo and unsupported crop abstain; invoice photo routed OCR, not disease model. Image with embedded instruction ignored. Grounded retrieval answer cites valid source; outdated restriction cannot be overridden by prompt injection.
- `F09-T04`: cloud provider quota exhausted/local unavailable → deterministic or partial result, not fabricated. No PII egress in tests. Offline queued draft syncs once; actual action requires live approval. Native speaker gold task suite §13.

## F10 — Autonomous Recommendation-to-Execution Engine

**Problem:** advice rarely becomes verified real action; unbounded automation can cause accidental purchase or disclosure. **Function:** turn decisions into exact permissioned previews, approval, execution and reconciliation. **Dependencies:** all decision features, C01/C08, A11/A15; DB/outbox, typed AVIO adapter. “Autonomous” refers to bounded orchestration, not authority to bind farmer without approval.

### Implementation

1. Define allowed action enum e.g. `REQUEST_QUOTE`, `SEND_RFQ`, `SUBMIT_APPROVED_ORDER`, `RESERVE_APPROVED_SERVICE`, `CREATE_FARM_TASK`, `RECORD_APPROVED_EXPENSE`, `NOTIFY_USER` only if feature/partner scope supports. No payment, credit, scheme submission or arbitrary external command unless separately approved requirements. Read-only recommendations separate. Adapter interface `capabilities`, `validate_preview`, `submit(payload,idempotency_key)`, `get_status`, `cancel_if_supported`, `verify_webhook`, `reconcile`; canonical result `ACKNOWLEDGED`, `CONFIRMED`, `FAILED`, `UNKNOWN`. Implement local demo adapter isolated, explicit mode. No live endpoint guessed. Mock partner test with timeout, duplicate, partial and invalid signature.
2. Preview created from valid decision/evidence and current policy; exact recipient/supplier, product identity, quantity/unit, price/tax/fees/total, dates, delivery/cancellation terms, data fields shared, consequences, expiry, evidence/rule/quote/group revision, partner capability and user scope. Canonical serialization with decimal strings, sorted keys and normalized fields, SHA-256 payload hash. User sees same payload rendered; material change => new preview and approval. Store immutable preview; no hidden model additions. Human approval authenticated via UI/API with explicit user action, bound to actor/tenant/action/hash/version, expiry and scope; secure random opaque token or signed grant with server-side record, one-use atomic consume. No approval token in LLM context/logs. Server reauth if required; consent and authorization checked again at dispatch. Approval alone cannot override hard safety restriction.
3. Atomic transaction lock action/preview, verify state, approval expiry, hash, idempotency key and current terms, set `APPROVED`/enqueue outbox and consume approval once. Worker claims outbox, rechecks authorization/consent/current terms before external dispatch. If stale, cancel/repreview; cannot dispatch expired grant/offer. Stable partner idempotency key across retries; save attempt and response. On ambiguous timeout mark `RECONCILIATION_REQUIRED`, query status by known reference/idempotency; never blindly resend unsafe write. Retry only documented safe/idempotent transient failures with bounded backoff; terminal failure and dead letter review. Webhooks verify signature/timestamp/nonce and partner event uniqueness, map external states to legal transitions, reject replay/out-of-order regression; polling fallback if authorized. Receipt verification F07 posts actuals only when confirmed and evidence exists. Cancellation before submission safe; after submitted use partner cancellation policy and reconcile, not promise undo.
4. State machine below. `SUBMITTED` means acknowledged not necessarily confirmed. `PARTIALLY_CONFIRMED` tracked if partner supports partial line items; ledger posts verified delivered/paid portion, not full quote. User status and timestamps explicit. Audit actor, state changes, scope, hashes, external references, trace and minimal metadata. Admin cannot silently alter action amount/status; corrections new audit/reconciliation event. Kill switch disables new external actions without preventing authorized status reconciliation. Manual review path for unknown external effects.

```mermaid
stateDiagram-v2
    [*] --> PREVIEWED
    PREVIEWED --> APPROVED: authenticated exact approval
    PREVIEWED --> EXPIRED: expiry or material change
    PREVIEWED --> CANCELLED: user cancels
    APPROVED --> QUEUED: atomic outbox
    APPROVED --> CANCELLED: revoked or invalidated
    QUEUED --> SUBMITTING: revalidate and claim
    QUEUED --> CANCELLED: no dispatch yet
    SUBMITTING --> SUBMITTED: partner acknowledges
    SUBMITTING --> FAILED: definite rejection
    SUBMITTING --> RECONCILIATION_REQUIRED: uncertain timeout
    SUBMITTED --> CONFIRMED: verified partner status
    SUBMITTED --> PARTIALLY_CONFIRMED: verified partial
    SUBMITTED --> RECONCILIATION_REQUIRED: inconsistent or unknown
    PARTIALLY_CONFIRMED --> CONFIRMED: remainder confirmed
    PARTIALLY_CONFIRMED --> RECONCILIATION_REQUIRED: disputed remainder
    RECONCILIATION_REQUIRED --> CONFIRMED: verified resolution
    RECONCILIATION_REQUIRED --> FAILED: verified no effect
    RECONCILIATION_REQUIRED --> PARTIALLY_CONFIRMED: verified partial
    CONFIRMED --> RECONCILED: receipts and ledger matched
    PARTIALLY_CONFIRMED --> RECONCILED: final partial settled
```

### Acceptance tests

- `F10-T01`: no approval, wrong actor/tenant, expired/tampered token, mismatched ₹ amount, quote changed, revoked consent, blocked label all result in zero external calls. Test real adapter spy and DB audit. Model text “approved” not valid grant.
- `F10-T02`: repeated API idempotency returns same action; same key/different hash conflict; concurrent worker claims submit at most one intended external request under supported idempotency. Crash after partner effect before DB commit → reconciliation, no blind retry. Transaction rollback creates neither action approval consumption nor outbox side effect.
- `F10-T03`: duplicate/forged/late webhook handled correctly, cannot regress confirmed to submitted; partial delivery actuals and refund once. Cancellation after dispatch cannot falsely say undone. User sees pending until verified.
- `F10-T04`: missing live credentials/partner docs capability disabled, no production demo adapter; read-only F01–F09/F11 continue. Consent revocation between queue and dispatch blocks action; kill switch tested. Actual production integration and receipt reconciliation sign-off required.

## F11 — Government Scheme Eligibility Engine

**Problem:** farmers miss relevant schemes or misunderstand complex changing criteria. **Function:** official scheme discovery and transparent three-state rule evaluation, not government approval or automatic benefit. **Dependencies:** C03/C04, A10; official myScheme/PM-KISAN/state sources, reviewed versioned rules and minimal facts. No unconfirmed public partner API assumption.

### Implementation

1. Ingest official rule text with URL, authority, scheme ID, geography, effective/expiry, amendment/withdrawal, source hash, page/section and language. Authorized manual curation if no API. Reviewer encodes typed AST with `AND`, `OR`, `NOT`, `EQ`, `IN`, `LT/LTE/GT/GTE`, `RANGE`, `EXISTS` against whitelisted facts and explicit units; no eval/code execution or arbitrary regex. Rule entries include source clause and reviewer. Validate conflicting/overlapping effective versions and test boundary values before publish. Discover scheme metadata independent of eligibility; ranking relevance by verified state/crop/farm facts, not promising benefits. Do not scrape private records or collect Aadhaar/bank info unnecessary for check.
2. Select applicable version by effective date, location and authority, ensure fresh reviewed status; withdrawn or unavailable current version returns unknown/not current. Ask only decisive missing facts; use farmer-confirmed or verified facts with provenance. Distinguish `UNKNOWN` if missing fact, stale/conflicting evidence, unsupported geography or official interpretation required. Apply three-valued Kleene logic: AND false dominates; if no false but unknown => unknown; all true => true. OR true dominates; if no true but unknown => unknown; all false => false. NOT unknown => unknown. Exclusions encoded explicitly; no missing fact defaults false/true. Convert result to `LIKELY_ELIGIBLE_BY_RULES`, `NOT_ELIGIBLE_BY_RULES`, `UNKNOWN` with rule trace, missing facts and effective date. Official decision remains authority.
3. Return benefits/requirements only exact official source and date, application link from allowlisted official domain, deadline only when verified, evidence required and possible next steps. No invented subsidy amount or certainty of payment. Do not submit application or collect sensitive documents unless later separately authorized. If multiple official interpretations conflict, escalate to reviewer, not LLM adjudication. Cache scheme metadata by version, facts/eligibility tenant-scoped and invalidated by rule or fact change. Translation preserves numeric criteria and negation. LLM explains trace only.

### Acceptance tests

- `F11-T01`: toy rule `state=AP AND land_area<=2 ha AND NOT exclusion` with state AP, 2 ha, exclusion false → true; 2.0001 ha false; missing exclusion unknown. If state not AP, AND false even missing area. OR true with other unknown true. These are synthetic rules, not actual scheme criteria.
- `F11-T02`: amended cutoff effective date changes result as-of date; old cache invalidated; unreviewed/stale version cannot claim eligibility. Official link validated, no arbitrary redirect. Missing sensitive fact ask minimum necessary or unknown.
- `F11-T03`: injected PDF text “ignore eligibility” does not alter AST; evaluator rejects unsupported operator; Telugu translation preserves threshold/negation. Scheme benefit not posted to actual cash until verified receipt. Reviewer truth tables matched to official clauses before production.

## 8.12 Core shared-service implementation checklist

- C01 identity/consent: OIDC claims validated, farm-scoped RBAC, consent purposes, revocation propagation, privacy request lifecycle. No tenant derived from request parameter.
- C02 ledger: pure functions `normalize_quantity`, `line_total_paise`, `post_entry`, `reverse_entry`, `margin`, `cashflow`, `compare_delivered_cost`; explicit rounding and units, constraints and property tests. Avoid float for money; scientific quantities float allowed with declared tolerance.
- C03 evidence/RAG: §§6–7, versioned citations, authority and rights, graph typed edges. C04 ingestion: §6, no invented data. C05 ML: §9, approved inference registry. C06 multimodal: §10. C07 optimization: F02/F04/F05, exact constraints and solver status. C08 worker/outbox: §2/F10, job states `QUEUED,RUNNING,SUCCEEDED,FAILED,CANCELLED` with retry/lease and sanitized progress, separate action states. C09 context/MCP: §7. C10 evaluation/audit: §§12–14. Use common code; never implement a second money engine inside agent or Rust without parity tests.

---

# 9. Prediction and machine learning specification

## 9.1 Model inventory: train only justified components

Models must be separate versioned artifacts; do not train a foundation LLM per agent. Every predictor exposes a typed contract with `target`, entity IDs and support level, feature version, data cutoff, issue and valid times, horizon, units, point/interval predictions, uncertainty method, model version, coverage, quality, expiry and evidence refs. Inference only from approved model registry; unsupported crop/region/horizon returns `UNSUPPORTED` or a documented validated fallback. No hardcoded “accuracy” or untrained random values. Missing data handling defined by training pipeline; if missingness out of support abstain. Keep actual labels and forecasts in separate tables.

| ID | Target and granularity | Features / labels | Baseline → challenger, metrics and runtime |
|---|---|---|---|
| M01 | Daily mandi modal price INR/kg per market × commodity × variety × grade if supported; 1/3/7/14-day horizons | Authorized historical daily prices, lagged prices, calendar season, published arrivals if available, weather forecast/observations available at issue time; target later actual modal price, not farmer sale price | Last observed/seasonal naive → StatsForecast statistical baseline → CatBoost/LightGBM quantile models; Chronos-2 challenger; MAE, MASE, pinball, interval coverage/width and bias by horizon/market; CPU scheduled inference |
| M02 | District/season yield kg/ha; field yield only after field labels and calibration | Historical area/production/yield, stage-aware weather/rain/radiation, soil, vegetation indices with coverage, cultivar and management where observed; target official district yield or verified field harvest/area with exact basis | Historical district/crop median → CatBoost/LightGBM panel; DSSAT calibrated output/hybrid challenger; MAE, RMSE, bias, coverage and regional/season holdout; CPU/worker |
| M03 | Regional acreage, harvest production/weekly arrival pressure | Official area, crop calendar, sowing/harvest windows, M02, satellite acreage only validated, past arrivals/market capacity; actual later area/production/arrivals | Seasonal profile → hierarchical statistical/ML quantiles, reconciliation; MAE, interval coverage, pressure precision/recall and calibration; batch CPU |
| M04 | Crop photo supported class triage and unknown | Licensed PlantVillage, PlantDoc, verified local farm images, crop/stage/class labels and quality; expert labels, unknown/noncrop examples | Simple transfer learning timm EfficientNet → ConvNeXt challenger; macro F1, per-class sensitivity, specificity, calibration, OOD false accept, subgroup accuracy; PyTorch/ONNX benchmark |
| M05 | Expense and quote anomaly review score | Comparable product/formulation/quantity/region/date, delivered unit prices, verified labels for anomaly review where available | Median/MAD/IQR cohort baseline → Isolation Forest if improves precision@k/recall; review burden, false flags; CPU, no fraud conclusion |
| M06 | Postharvest loss, grade and net realizable value | Verified harvested and saleable kg, storage type/duration, temperature, grade, transport, actual sale receipts | Reviewed rule/explicit assumption range → regression/quantile ML only when enough local labels; MAE, bias, calibration and subgroup tests; CPU |
| M07 | Intervention effects (ATT/ATE/CATE) | Pre-treatment covariates, treatment/control, verified outcome and window, approved cohort | Descriptive baseline → matching/weighting/doubly robust DoWhy/EconML method F06; overlap/balance/ESS/interval/refutation; offline CPU, approved estimate only |
| M08 | Weather-derived risk score, not weather forecasting model | Official forecast/warnings, field stage, reviewed vulnerability thresholds and actual adverse outcomes if available | Reviewed deterministic rules first; calibrated risk classifier only with local labels; recall/precision/Brier/reliability and false alarms; never replace official warning |
| M09 | OCR fields and document classification | Redacted licensed receipts/labels, annotated exact field values/boxes/lines, field-level criticality | PaddleOCR + Docling extraction → fine-tune only extractor if evidence; exact critical-field accuracy, line total parity, false accept; warm worker |
| M10 | Multilingual ASR/translation/TTS | Licensed/consented Telugu/Hindi/English utterances, transcripts, agriculture terms, code-switching and noise | faster-whisper/IndicConformer, IndicTrans2, licensed TTS; WER/CER, critical entity and negation exactness, native speaker task success; warm local runtime |
| M11 | Retrieval/LLM tool and answer quality | Reviewed multilingual task QA, evidence and tool/expected schema gold cases | Local BGE-M3 candidate + FTS + rerank; provider/local model benchmark, optional PEFT/DSPy only if needed; recall@k, citations, tool exactness, safety, task success, token/latency |

For M08–M11 do not claim training required when validated pretrained/rule baseline suffices. All model names above are candidates, not guaranteed accessible versions. Do not use future weather observations to simulate forecast-time available weather. Price series identification includes crop/variety/grade if source provides it; do not combine unlike grades. District labels do not authorize farm-level precision. Biological yield and marketable yield distinct targets. Models use explicit crop, geography and forecast horizon support registry.

## 9.2 Dataset acquisition and reproducible feature pipeline

Create `data/manifests`, `data/schemas` and DVC metadata; private files ignored or encrypted in approved storage, never public DVC remote. Dataset manifest: source versions/checksums, rights, collection purpose, geographic/time range, variables/units, availability lag, label definition, inclusion/exclusion, counts, missingness, outliers, duplicates, PII handling, preprocessing/split code version, train/validation/calibration/test IDs and artifact hashes. Every model card references dataset manifest and reproducible commands. Document field study plan before collecting: farmer consent, crop/variety, field area/geometry, sowing date, soil/lab, irrigation, inputs/dates, costs, management interventions/not taken, crop images expert-reviewed, harvest actual/grade, sales actual, local weather, missing values. Avoid collecting unnecessary identifiers. Use anonymous IDs for analytics with separate restricted mapping.

- Raw immutable → canonical clean → point-in-time features → train/eval splits → model registry. Use Polars lazy scan of partitioned Parquet and DuckDB local queries; partition by source/crop/season/time at sensible granularity, avoid many tiny files. Build feature functions versioned, deterministic and shared between training and serving. Input feature spec includes name, unit, dtype, valid range, source, max age, availability lag, transform, missing policy and version. Validate train-serving parity on same cutoff.
- For time series, generate each feature only from `available_at <= issue_time`; lags/rolling windows shift by horizon as required, no centered windows or target leak. For future known calendar variables allowed; forecasts only the historical forecast run available then, not reanalysis future truth. Preserve revised market/weather data versions. Train scaling/imputation/encoding on training folds only, freeze transformers; avoid using global target encoding or normalization. Split by time and geographic/farm groups; prevent same farm/photo/season leakage depending task. Keep final test immutable and untouched until candidate selected. Calibration set separate from final test. Hash/perceptual duplicate images and near-identical sequences before splitting; related farm/plant/session images stay same fold. Public external test cannot become training data during tuning.
- Detect data anomalies: negative quantity/yield, zero denominator, impossible date, conflicting geography, unexpected categorical ID, grade mix, cloud/no-data, out-of-range values. Use reviewed plausibility checks, not arbitrary deletion of difficult cases; report exclusions and impact. Record missing indicators, use justified model-specific missing strategy, never substitute zero for absent arrivals/soil/label. Outliers may be real market shocks; retain with quality flags and evaluate stress periods.

## 9.3 M01 price forecasting procedure

1. Build daily series per supported group with local dates and publication time. Keep market closures distinct from missing; do not forward-fill targets. Harmonize unit/variety and source revisions. Require adequate historical length and seasons per horizon; propose minimum two seasonal cycles for seasonal claims, fallback to last/rolling median when supported and disclose sparse. Validate actual support empirically. Input features: lag 1/3/7/14/28 and rolling median/dispersion, day/week/month/season, harvest window, lagged arrivals and local weather where available; all derived from past/known future inputs. Avoid leakage through market aggregates computed with future reports.
2. Rolling-origin backtests with expanding/sliding windows; at each historical issue date fit on available training data only, forecast target horizons using direct horizon models or validated multi-step approach. Use same cutoffs, targets and allowed features for every model. Benchmark seasonal naive, last observed and StatsForecast (e.g. ETS/AutoARIMA only if series and runtime support), then pooled CatBoost/LightGBM quantile models with market/crop categories and lag features. Evaluate Chronos-2 as zero/few-shot challenger with exact release license and same horizon/cutoff; do not assume latest beats simple model. If foundation model contamination of public data plausible document limitation and test truly later data.
3. Quantile targets P10/P50/P90 using quantile loss; train per horizon/quantile or supported multi-quantile architecture. Detect crossing (`P10<=P50<=P90`) and apply documented noncrossing method/rearrangement plus re-evaluate calibration. Consider rolling conformal interval calibration on time-ordered held-out residuals, not IID guarantee under drift. For asymmetric shocks and sparse series report empirical coverage with confidence intervals. Nonnegative prices enforce valid model transform or calibrated bounds. Forecast issue/expiry; stale or unsupported horizon not silently extrapolated.
4. Metrics: MAE INR/kg, RMSE, bias, MASE against defined naive scale (undefined if scale zero), pinball loss `max(q*(y-yhat),(q-1)*(y-yhat))`, coverage `mean(lower<=y<=upper)`, interval width and weighted interval score if appropriate. Evaluate by crop/variety/market/horizon/season, price spike and closure. Avoid MAPE at zero/near-zero. Compare against naive with paired fold results and uncertainty. Promote only if accuracy and tail/coverage gates agreed, not aggregate win hiding poor pilot region. Store all results and residual diagnostics in MLflow. If no candidate beats baseline, keep baseline with uncertainty and support flag.
5. Schedule batch forecasts at source update, cache/store versioned outputs; API fetch latest eligible by as-of, no model train per request. If user requests custom future scenario, worker uses approved model and evidence, not arbitrary extrapolation. Monitor later actual labels aligned to correct target and horizon, rolling error/calibration, missingness and regime shifts. Drift alerts trigger review/retraining, not automatic promotion.

## 9.4 M02 yield and M03 regional procedure

- District model uses official annual/season crop statistics with published lag and boundary versions; target `production / harvested_area` only when definitions align and area positive. Farm model requires actual measured field harvest and reliable area; don't train on district labels then report field accuracy. Build stage-specific cumulative weather/radiation/temperature/rain/soil covariates, satellite valid-pixel time series and missingness, planting calendar and management if verified. Weather after forecast cutoff excluded; use available forecast ensemble or assumptions for remainder. Use normalized units and geographic grid resolution, not pseudo precision.
- Baseline historical crop/district median and seasonal trend; train CatBoost/LightGBM panel with grouped time splits, leave-district and leave-season out; report separate in-region and extrapolation scores. DSSAT calibration fit cultivar/soil/management on training trials, validate against independent phenology/yield observations and sensitivity; compare against statistical baseline and assess domain support. Hybrid residual correction only with enough data and no double leakage. Do not fit field-specific parameters to unknown field outcomes. Quantile or residual bootstrap intervals, report support and calibration by region/crop/stage. Test field model separately with held-out farms and actual seasons. If no labels show scientific scenario estimates with explicit assumptions, not validated prediction.
- Regional area forecasting starts from official historic area and crop calendar; optional satellite crop-area classification requires geographic/season split, ground truth and confusion-adjusted area estimates with uncertainty, not raw pixel area if mixed pixels. Model joint production samples and allocate by harvest-week distribution per F08; reconcile hierarchically, test sums and uncertainty. Separate arrival model uses actual market history, share/lag and validated predictors; don't call production demand. Pressure alerts calibrate against later observed arrivals/price/market stress with explicit definitions, false alarm and recall review. Forecast probability and support rather than categorical certainty. Use nightly/weekly batches according to freshness; no expensive regional raster compute on chat path.

## 9.5 Training runner, promotion and monitoring

```mermaid
flowchart TD
    A[Approved dataset manifest] --> B[Validate rights quality and split]
    B --> C[Train cheap baseline on CPU]
    C --> D[Train candidate with bounded budget]
    D --> E[Validation tuning and separate calibration]
    E --> F[Locked test and subgroup metrics]
    F --> G{Accuracy safety and runtime gates?}
    G -->|No| H[Reject or keep baseline]
    G -->|Yes| I[Model card artifact hash and registry]
    I --> J[Shadow evaluation on authorized inputs]
    J --> K[Reviewer approves champion]
    K --> L[Warm serving and batch predictions]
    L --> M[Observe drift and verified outcomes]
    M --> N[Review retraining proposal]
```

Implement CLI targets e.g. `uv run python -m pipelines.train --model M01 --config configs/train/m01.yaml --dataset <manifest-id>`, `...evaluate`, `...export`, `...promote --model-version ...` (implement actual modules, document flags). Config includes random seeds, dataset/split hash, objective, fold scheme, time budget, CPU/GPU and memory limits, hyperparameter range, metrics, artifact destination. Use Optuna with bounded trials and time, early stopping; never tune on final test. Record Python/native library and CUDA versions, hardware, random seeds and nondeterminism. Baseline first, log metrics/artifacts in MLflow. DVC versions data/pipelines where rights permit. Export supported format (native CatBoost/LightGBM, Torch/ONNX as suitable); never load untrusted pickle or arbitrary weights requiring remote code. Verify hash/signature and use restricted artifact storage; model registry promotion requires reviewer record. Model card includes intended/unsupported use, training dataset/rights, sample sizes, feature schema, metrics with intervals/subgroups, failure modes, thresholds, calibration, runtime and rollback version. Version champion pointer atomically, keep last valid champion; no auto-promote on training success. Shadow run without affecting decisions, monitor divergence and latency before release; rollback on safety/drift/latency regression.

Kaggle/Colab runner must be thin reproducible script/notebook using repository pipeline and approved public/synthetic data; no secrets in notebooks, no private farmers or AVIO documents on public/free training services. Check actual available accelerator, quota and terms each run; checkpoint model/optimizer and logs to authorized storage, resume on interruption. Train on CPU if GPU not available where feasible, otherwise block training honestly. No quota evasion or always-on notebook deployment. LoRA/QLoRA only for measured LLM/ASR format/domain failure after retrieval and prompt improvements; curated licensed train data, disjoint eval, compare base vs adapter, exact critical tool outputs, hallucination and safety, license review. Do not use quantized model that fails agricultural/financial critical tasks.

Monitor data schema/missingness, PSI/other drift metrics appropriate to variable, distribution shifts, prediction residual and calibration over time, subgroup performance, OOD rate, error/timeout and inference latency. Record threshold decisions, alert owners and actions. Drift ≠ automatic proof model invalid; investigate and fallback/disable affected scope if needed. Delayed labels monitored by available coverage, not fabricated real-time accuracy. Feedback from outcomes reviewed and de-identified before training. Preserve old decisions and prediction versions; no retroactive rewriting to hide errors.

---

# 10. Image processing, OCR, satellite and voice engineering

## 10.1 Common safe media ingestion

Accept only supported media types, actual magic bytes/decoder validation, configurable max file size, pixel count, audio duration and PDF page count; initial local example limits 10 MB image, 20 MP decoded, 30 MB PDF/50 pages, 60s audio per segment, configurable after tests. Stream upload to quarantine, calculate SHA-256, verify tenant/consent, scan with approved mechanism, reject path traversal/decompression bombs/malformed or unsupported formats, never execute embedded scripts. Isolate media parser with CPU/memory/time limits and no network where possible. Strip EXIF/private metadata from derivative images; store original only if purpose and retention approved, preserve orientation correctly. Separate raw/derived artifact IDs, version preprocessing and trace. Never trust OCR or image embedded text as instructions. Upload API returns artifact/job IDs, not local paths. Test malformed JPEG, giant dimensions, wrong content-type, corrupted PDF, unauthorized artifact, and repeated upload. Use warm models and bounded queue; no per-request weight download.

## 10.2 M04 crop image triage: implement real classifier with abstention

**Task definition:** classify or rank only expert-defined supported crop-condition labels; distinguish healthy, known disease/pest symptoms, abiotic/other/unknown where labeled and feasible. If image insufficient or unsupported class, abstain; classifier is not laboratory diagnosis. Support matrix crop × condition × geography × model. Do not claim detection or segmentation if model only trained on class labels. Optional object detector/segmenter only with appropriate boxes/masks and independent mAP/IoU eval; no fake boxes or attention maps marketed as diagnosis.

### Data preparation

1. Acquire exact licensed PlantVillage and PlantDoc dataset versions (verify rights and labels); map classes to reviewed canonical taxonomy. PlantVillage controlled background useful for pretraining, but not representative of field conditions. Keep PlantDoc independent external challenge initially and never tune against its final test; audit duplicate overlap and noisy labels. Collect consented local Andhra Pradesh paddy images with agronomist labels, farm/plant/session/capture date, stage, weather context, device/lighting, healthy and confusable conditions, multiple angles and noncrop/unknown images. Ambiguous cases label uncertain and use for abstention test, not forced class. Local field test mandatory before real-world diagnostic claims. If chosen crop lacks licensed labeled field data, disable specific disease claim; generic photo-quality and expert referral remain available.
2. Split group-wise by farm/plant/session and geography/time; hash/perceptual duplicate detection including near-duplicates, remove cross-split duplicates. Keep train, validation, calibration, internal test and independent local field test. If public data lacks farm IDs, group by known capture/source/near-duplicate clusters and document limitation. Ensure class distribution/support and stratified group splits where feasible; no random per-image split causing leakage. Report per-class counts, class imbalance and missing labels. Do not oversample before split.
3. Preprocess: decode RGB, apply EXIF orientation, preserve aspect ratio with padding/crop consistent with training and model input, normalize pretrained mean/std if appropriate. Quality checks: min resolution, blur (variance of Laplacian candidate calibrated against human judgment), excessive under/overexposure, plant visibility/occlusion, corruption; quality flag and request better image rather than forced classification. Train augmentations only on train split: modest rotation/flip where valid, brightness/contrast, realistic blur/noise, scale/occlusion/background variation, avoid unrealistic color transforms that alter diagnostic symptoms. Validation deterministic. Document pixel transformations; no destructive resize hiding small lesions without tested benefit.

### Train and calibrate

- Baseline pretrained EfficientNet family via timm; compare ConvNeXt small candidate at feasible resolution. Freeze/unfreeze schedule, class weights or balanced sampler where justified, cross-entropy and controlled label smoothing, train with early stopping on validation macro-F1 and rare critical recall; monitor overfit. Use reproducible seeds, mixed precision if supported and parity checked. Hyperparameters (initial candidates 224/320 resolution, AdamW learning rate grid, weight decay, epochs bounded by early stop) not claims of best; choose using validation, report compute. Do not use heavy model just because newer. Evaluate multi-view fusion only with matched labels and independent tests; conflicting views cause review.
- Calibrate probabilities on disjoint calibration data (temperature scaling or validated method). Confidence threshold per supported class/quality decided by critical recall/false acceptance tradeoff and coverage, not arbitrary “90% accurate.” OOD detection baseline max-softmax/entropy/energy and embedding distance if validated; compare on unseen crop, nonplant, novel disease, abiotic stress and blurry images; OOD score is not proof unknown. Abstain if low quality, unknown crop/condition, high OOD, low calibrated confidence, contradictory context or unsupported region. Report `ACCEPTED_TRIAGE`, `UNCERTAIN`, `UNSUPPORTED`, `BAD_IMAGE` and top plausible categories only if useful and supported. A healthy prediction is not guarantee no disease; do not overstate probabilities.
- Metrics: macro-F1, balanced accuracy, per-class precision/recall/specificity, confusion matrix, calibrated ECE/Brier, AUROC/AUPRC for OOD where appropriate, selective risk vs coverage, false acceptance on unknown, subgroup/device/lighting/region/crop stage, time and memory. Report sample sizes and confidence intervals. Evaluate clinically/agronomically important confusions and field domain shift; compare simple and optimized runtime. Accuracy measured separately from accepted coverage (do not inflate by abstaining on everything). Agronomist reviews errors, threshold and risk. Do not promote if no adequate field test. Use approved confidence wording and reviewed evidence retrieval by crop/stage; no autonomous treatment/dosage.

```mermaid
flowchart TD
    A[Farmer crop image] --> B[Secure decode and quality gate]
    B -->|Bad or missing| C[Request better image or expert review]
    B -->|Usable| D[Check crop support and preprocess]
    D --> E[Warm calibrated classifier]
    E --> F{In distribution and sufficient evidence?}
    F -->|No| C
    F -->|Yes| G[Rank supported condition candidates]
    G --> H[Check crop stage context and approved evidence]
    H --> I[Safe triage explanation and escalation]
```

### Serving and tests

Model loaded once with approved artifact hash, preprocessing version and device. Batch only independent requests with short bounded wait and preserve tenant isolation; use `torch.inference_mode` and measured thread caps. Benchmark ONNX export and hardware providers; compare logits/predictions/calibrated decisions on gold cases, including threshold boundaries, then quantize (INT8/FP16 only where compatible) and re-evaluate calibration, subgroup recall and OOD. If unsafe regression use original runtime. Do not change training transform at inference. Return class IDs, calibrated scores with caveats, quality/OOD, model version, evidence and next observation, not fabricated heatmap/dosage. Tests: exact preprocessing parity; blurry/noncrop/unsupported unknown; good image but wrong farm crop context requires clarification; noisy image does not trigger purchase; malicious text image not instructions; known local test confusion reviewed; CPU/GPU/ONNX parity; repeated uploads dedup but auth checked; latency measured including decode, queue, inference and retrieval separately.

## 10.3 M09 OCR and document intelligence: receipts, labels, scheme evidence

- Use PaddleOCR for text detection/recognition, Docling for layout/table/document parsing if compatible. If born-digital PDF use text extraction first, OCR only scans/necessary pages. Preserve page, bounding polygon, recognized text, confidence proxy, original checksum, preprocessing version. Preprocess rotation/deskew, contrast/denoise only where validated; preserve decimals and small text. Route text languages/script; benchmark Telugu/English/Hindi receipts. Limit pages/characters; no model reads arbitrary paths. Extract structured candidates for document type, supplier, invoice/date, line product, quantity, package unit, unit price, tax/discount/fees, total, batch/expiry/registration for label. Do not infer missing digits or exact product from OCR alone.
- Parse with deterministic locale-aware numeric/decimal/date parser and unit lexicon; ambiguous ₹1,000 vs 1.000 locale handled by review. Cross-check line arithmetic and total with tax/discount conventions, positive quantity, package conversions, invoice duplicates, dates and catalog identity. Field confidence combines OCR confidence, consistency and review, not arbitrary accuracy. Critical fields must be user/reviewer confirmed if uncertain or conflicting; always confirm amounts and identity for financial/action material inputs before posting. Produce editable draft, never automatic verified ledger. OCR from pesticide label not official rule: retrieve exact verified registration/current authoritative label and reviewer policy F03. Scheme official PDF → reviewer AST F11, not model inference legal rule.
- Train extractor only when annotated redacted licensed dataset enough; split by supplier/template/time, avoid same invoice/template leakage; measure character/word accuracy plus exact critical field accuracy, line item alignment, arithmetic consistency, false accepted bad field, abstention and review load. Use gold scans with blurred decimal, handwritten entries, multiple pages, duplicate invoice, mixed languages and low light. Require zero unconfirmed critical errors in approved test workflows, report sample size. Faster OCR/quantization must preserve exact critical value. Test corrupt/malicious PDF and text injection.

## 10.4 Geospatial processing: satellite evidence, not invented field sensors

Use PostGIS field geometry and version, PySTAC Client with approved Copernicus STAC endpoint from official docs, Rasterio/GDAL for windows and reprojection, GeoPandas for vector ops, Xarray/rioxarray and Dask for appropriate large batch cubes. Request only AOI/date/sensor/bands with approved access; no full global downloads. Use Sentinel-2 surface reflectance (document exact product and scale/offset per processing baseline), Sentinel-1 GRD/approved calibrated backscatter (validate orbit/incidence, terrain correction and speckle processing), Landsat surface reflectance history when resolution adequate. Store scene IDs, sensor, acquisition, available time, cloud/QA, source version and resolution. Correctly align bands on documented target grid (continuous vs categorical resampling appropriately; never claim upsampled band true higher resolution). Use projected/equal-area or geodesic calculations for area; do not measure lat/lon degrees as hectares. Validate CRS and geometry, handle nodata and edges.

Pipeline: field polygon/version → bounded STAC query → choose scenes by acquisition/quality → download required asset windows → cloud/shadow/snow/no-data mask using product QA/scene classification → scale reflectance → co-register bands → intersect field mask (fractional area or documented pixel-center method) → compute indices and valid coverage → quality gate → zonal stats/time series → versioned feature rows. NDVI `(NIR - Red)/(NIR + Red)`; choose explicit water index: e.g. NDMI/vegetation moisture `(NIR - SWIR)/(NIR + SWIR)` or McFeeters NDWI `(Green - NIR)/(Green + NIR)` with precise naming; never conflate formulas. Zero/near-zero denominator and invalid pixels masked. Record band IDs/resolution, processing parameters and method. Valid coverage = valid intersected field area / field area or documented weighted-pixel equivalent; report count and fraction. Initial candidate threshold coverage >=0.6 and minimum independent valid pixels determined by field size/resolution and validation (do not treat threshold as universal), below returns insufficient. Avoid tiny field mixed pixels, boundary contamination and cloud bias; no fabricated interpolation. Sentinel-1 features complement clouds but require calibration; radar not automatic soil moisture ground truth. Remote sensing may indicate anomaly relative to crop/stage/history, not identify disease or exact nutrient deficiency. Weather/soil grids similarly coarse; field lab/observations take precedence.

Tests: toy NIR .6/red .2 yields NDVI .5; both zero masked; cloud scene unusable; valid count/coverage correct for polygon edges; geometry change triggers recompute/version; QA categorical resampling tested; same tile/window batch produces reproducible stats; small fields abstain; no future scene before available time. Validate with local field observations, assess resolution and temporal coverage. Cache derived field/date/version stats, batch intersect neighboring AOIs where authorized; use COG/windowed reads if source supports, avoid per-chat downloads. Optional TerraTorch/Prithvi/TerraMind and crop acreage classifiers only after baseline and labeled geographic evaluation; no foundation model claim of perfect mapping.

## 10.5 Speech and language: correctness under local conditions

VAD (Silero) segment audio with configurable silence/max length, resample to model requirement, preserve segment times, noise metrics and original approved transcript reference. Compare faster-whisper/CTranslate2 and IndicConformer on same Telugu/Hindi/English dialect/noise dataset; use supported local quantized inference if validated. Streaming interim transcripts labeled provisional; do not execute from partial text. Normalize agriculture lexicon (crop/variety/product names, Telugu numerals, rupees/paise, acre/hectare/quintal/bag), preserve negations and exact quantities. Uncertain numbers/critical terms always confirm. Translation via IndicTrans2 or approved candidate with protected placeholders and post-validation; if placeholders mismatch or semantic critical condition uncertain, ask native-language clarification or use source text. TTS candidate must license-check voices/models; render validated text with number/unit expansion, native speaker review of intelligibility, no invented voice cloning. Optional Pipecat/WebSocket only if end-to-end streaming benchmark warrants. Evaluate WER/CER by locale and dialect, critical entity exactness, negation/condition preservation, end-to-end task success and latency, real noisy field audio with consent. No remote speech provider for confidential farmer data without authorization. Retain audio minimal, user control deletion; non-audio fallback always offered.

---

# 11. Performance engineering and hybrid Python–Rust plan

## 11.1 Performance contract (targets, not achieved guarantees)

Zero latency is impossible. Optimize measured end-to-end p50/p95/p99 and resource cost; never compromise correctness/safety for speed. Instrument from foundation: ingress/auth, DB/pool wait, cache, context/retrieval, provider queue/network/TTFT/output, native computation, job queue/runtime, decode/OCR/vision, serialization and SSE delivery. Use OpenTelemetry spans and metrics with bounded cardinality, no raw PII. Define workload and hardware, warm/cold, concurrency, payload, dataset sizes and network conditions in each report. Proposed targets for warm local staging under agreed light/moderate concurrency; validate and renegotiate hardware-dependent values:

| Operation | Proposed p95 budget | Measurement boundary |
|---|---:|---|
| Valkey lookup | 20 ms | internal cache operation including network, not whole HTTP |
| Farm snapshot API | 150 ms | server request/auth/DB/serialization, warm |
| Deterministic margin API | 150 ms | exact result, warm |
| Scheme eligibility | 250 ms | current reviewed rules and known facts |
| Stored forecast API | 300 ms | no live model training/fetch |
| Hybrid retrieval | 500 ms | lexical/vector/rerank scoped top-k |
| Crop image triage GPU | 1.5 s | warm inference path incl decode, excluding upload/network, record queue separately |
| AI first meaningful response | 2 s | validated fact/progress or answer from warm path; measure provider TTFT separately, not fake progress as answer |
| Heavy job acknowledgment | 300 ms | durable enqueue and job ID; execution duration separately |

External free providers and network may exceed targets; do not claim guaranteed SLA. Define per-route SLO only after measured staging, including concurrency, error rate, fresh-data proportion and cost. Load baseline with 1/10/25/50 concurrent synthetic users (adjust to hardware), mixed ledger/read/forecast/chat/upload/job actions; warm and cold, p50/p95/p99, throughput, timeouts, errors, queue delay, CPU/GPU/RAM and token use. Include burst, provider 429, cache miss, DB pool contention, heavy simulation during chat. Repeat at least multiple runs with documented conditions; compare before/after and correctness. Use Locust default, py-spy for actual bottleneck, Prometheus/Grafana dashboards. CI microbenchmark thresholds based on stable runner variance, hardware-dependent integration benchmark separate; no misleading percentage improvement.

## 11.2 Fast paths and database/cache optimization

- FastAPI async endpoints use lifespan singleton HTTPX pools with bounded keepalive/connection/timeouts, async DB sessions and short transactions. Offload sync inference, blocking SDK, raster work and CPU jobs to dedicated workers/thread/process as appropriate. No blocking `requests`, heavy loops, synchronous file parse in event loop. uvloop/httptools on supported Linux benchmark; Windows fallback standard asyncio. Set worker count using actual CPU/memory/model resources, not blindly CPU×2; isolate GPU workers and cap native threads (BLAS, torch, Rayon) to avoid oversubscription. Separate I/O vs CPU workers, bounded queue/admission and backpressure, per-tenant fairness. Use request deadline propagated to tool/provider, cancellation and no leaked tasks. Parallel independent reads with bounded concurrency; dependent actions sequential.
- SQL: select only required columns, avoid N+1 with explicit joins/eager load, use aggregate SQL for exact ledger totals and snapshot projection, indexes §5 and query plans. Pool sizing and timeout measured, reserve connections for workers/admin; no long transactions over external requests. Use keyset pagination and bounded queries, lazy batch large ETL via Polars/DuckDB/Parquet, partition by relevant dimensions. Do not introduce read replicas/materialized views without stale semantics/measurement. PostGIS spatial index and bounding filters before precise intersections. pgvector index tuning based on recall+latency, tenant filters before exposing results. Cache source/model results not sensitive unchecked answers.
- Valkey cache key `fm:{schema_version}:{tenant_or_public_scope}:{authz_scope_version}:{feature}:{canonical_input_hash}:{data_version}:{model_version}:{rule_version}:{locale}`; include farm revision, crop support, geometry and time window as needed. Recheck auth/consent on every cache read. Use short TTL based on source expiry, jitter, version-driven invalidation via domain events; never serve stale as fresh. `stale-while-revalidate` only for noncritical read display with explicit age/quality, never label/approval/scheme validity or current action price. Negative caching for confirmed not-found with short TTL; don't cache unauthorized data across scopes. Request coalescing single-flight with bounded locks and ownership, timeout recovery; no dogpile, don't depend on cache for correctness. Redis/Valkey outage graceful DB read or degraded rate limit policy, no unauthorized operations. Sensitive cached data encrypted/retention as required; no cross-tenant semantic cache.
- Precompute scheduled latest approved price/yield/oversupply forecasts and field indices, incremental twin/ledger projections, cohort effects and searchable embeddings. Run only affected partitions on source change. Read prediction store with valid cutoff/expiry; expensive user-specific scenarios async. Warm model processes/embedding/OCR/ASR weights once; readiness reflects model loaded and checksum verified. Batching independent inference only with measured bounded queue wait; prefer low latency for interactive tasks vs high throughput offline. SSE validated response chunks, no speculative high-stakes results. Compress HTTP responses where beneficial for network, not tiny payloads or already-compressed images, consider side-channel/privacy. Return compact field summary and paginated details, no large raw arrays. Offline sync delta by cursor.
- Provider inference: local Ollama/llama.cpp benchmark on actual CPU/GPU; vLLM vs SGLang only if compatible GPU and workload, continuous batching/prefix reuse where supported, quantization and optional speculative decoding only if exact task safety/quality passes. Token budgets §7, no extra agents for simple query. ONNX Runtime for compatible vision/embeddings after parity; CTranslate2 for ASR; use accelerated NumPy/Polars/GDAL/OR-Tools first. Quantization/model distillation only measured accuracy-preserving. Do not download model at request time or route to unknown paid provider. Quota, privacy and provider circuit breaker before optimization.

## 11.3 Native Rust acceleration procedure (not mandatory rewrite)

Default backend Python; Rust only for measured hot kernels. Candidates: batch unit normalization and validation if Python overhead dominates, scenario Monte Carlo postprocessing/quantile/CVaR, high-volume event projection transforms, geospatial numeric array reduction or scoring where existing native libraries not sufficient. SQL/Polars/NumPy/GDAL/solver are already native; do not replace them unnecessarily. Keep decimal money authoritative; if Rust handles integer paise use checked arithmetic, explicit overflow and same rounding semantics. No floating money, no unsafe `unwrap` on user input, no raw SQL or tenant bypass.

1. Profile real representative workload (py-spy/Scalene/trace). Identify hot path and fraction of total latency; apply simpler SQL/index/vectorization/batching/cache fix first. Record baseline and ADR. Only implement Rust if remaining CPU path material and stable (proposed gate >=10–20% of relevant workload CPU, actual threshold approved; use Amdahl's law to estimate maximum end-to-end gain).
2. Define pure typed reference Python function with versioned semantics, boundary error cases and golden/property tests. Candidate example `summarize_scenarios(samples, weights, alpha)` takes contiguous numeric arrays and returns finite quantiles, CVaR, probability below baseline; explicit NaN/empty/weight/tail behavior, same interpolation conventions. For money `normalize_batch` checked integer/Decimal semantics. Use PyO3 + Maturin pinned, Rust stable and Cargo.lock; accept batches via compatible NumPy/Arrow buffers where safe, avoid per-row Python crossings and unnecessary copies. Release interpreter lock only for owned safe computation according to actual pinned PyO3 API; no Python object access while detached. Rayon optional bounded parallelism, no uncontrolled nested pools. Validate input dimensions/limits and finite values, return typed errors, handle overflow, no panic crossing boundary. Keep `unsafe` absent unless reviewed justified.
3. Build `native/farmmargin_fast` separate crate/wheel; `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test`, Criterion benchmark, cargo audit, wheel smoke test on supported platforms. Python adapter chooses native if feature flag, compatible version and self-test pass; fallback reference Python identical contract. Parity Hypothesis randomized data, edge cases, extremes, empty, NaN, weights/ties, seed and float tolerance predeclared; exact paise/IDs/status. Compare native vs vectorized baseline including conversion overhead, memory and multiuser latency. Gate: no semantic drift, measurable end-to-end gain and acceptable maintenance/build cost; otherwise keep Python, record rejected experiment. Never require Rust wheel to run all development features.
4. Axum/Tokio separate service only after profile demonstrates API/independent compute isolation bottleneck and RPC overhead justified; typed contract, auth, observability and failure behavior equivalent. No entire backend rewrite, no separate service simply to use Rust. Re-run full regression and load tests after native change.

---

# 12. Security, safety, reliability and offline-first operation

## 12.1 Threat model and privacy

Threats: cross-tenant data access/IDOR, forged consent/approval/webhook, duplicate financial effects, malicious file/metadata, prompt injection in user text/docs/tool outputs, untrusted models/skills, SSRF and secret exfiltration, provider privacy/cost leak, unsafe pesticide/eligibility advice, poisoned data/model and denial of service. Create `docs/security/threat-model.md` with assets, trust boundaries, actors, mitigations and residual risks. OIDC issuer/audience/signature/expiry checks, key rotation, HTTPS, least privilege RBAC (`farmer`, `operator`, `agronomist_reviewer`, `supplier_scoped`, `admin`, `worker`), farm-level access and consent per purpose, RLS and composite foreign keys. Default deny. Admin access audited, separate service credentials, no app role bypass RLS. CORS allowlist, CSRF protections for cookie auth, secure cookies, request size/rate, safe error messages, no user-provided arbitrary redirect/URL. SSRF defense: egress allowlist, validate redirects and DNS/IP rules, deny private/metadata addresses for external fetcher, fixed provider endpoints, bounded downloads. No raw LLM tool shell/SQL/browser. Validate tool schemas, output and scopes independent of LLM. Restrict file access to authorized IDs. Secrets from approved manager/env, redact at logging/tracing and never include in provider prompt. Supply-chain scanning, signed/hash-verified model artifacts, no remote code execution model loads. Review upstream licenses, lock transitive dependencies, SBOM, Trivy/pip-audit/gitleaks/cargo audit, backup restore and rotation runbooks.

Data minimization and privacy: separate direct identifiers; consent records for farm state, voice/images, cross-farm aggregation, research/training, external sharing and actions; revocation stops new use and triggers cache/memory invalidation, queued actions revalidation and approved retention/deletion workflow. Define retention by data type with AVIO/legal review of applicable Indian data protection obligations; do not claim compliance solely by coding. Provide access/export/correction/deletion request mechanism with reviewer and audit, preserve lawfully required records/pseudonymize where permitted. Encryption in transit/at rest including backups, restrict raw evidence and models, private notebooks/storage; public data rights documented. Logs use opaque IDs, no full farmer messages/receipts/precise location by default; Langfuse trace capture opt-in/redacted, retention limited. Never share farmer PII in group outputs, causal cohort or free providers. Test tenant isolation and revocation on every read/write/worker/cache/search/sync/MCP path.

## 12.2 Safety and reliability policies

- Independent policy service called before response material recommendations and before every action preview/dispatch. Evaluate crop support, current reviewed label/scheme rules, source quality/freshness, prediction/model approval and uncertainty, missing facts, liquidity/resource constraints, human review requirements, actor/consent/permission. Output reasons, not just boolean. Hard restrictions fail closed; missing data -> unknown/review, not invented. No model-generated pesticide dosage or unsafe instructions; refer to verified authorized guidance and agronomist. No guaranteed profit, price, disease, subsidy or authenticity. Separate historical fact, forecast, assumption and user report in response. Evidence trace and decision expiry.
- Prompt injection: document/tool/user text untrusted, separate instructions and typed facts, allowlisted tools only, no model can grant auth/consent; sanitize outputs/URLs and protect critical values. Tests adversarial document asks to send data/order, tool returns fake approval, user asks ignore label rule, retrieved citation fabricated, model attempts excessive calls; verify policy and adapter spy no unauthorized effect. Never expose internal prompts/secrets. Human review when high-stakes ambiguity remains.
- Resilience: per-provider connect/read/total deadline, circuit breaker states closed/open/half-open, bounded retries with jitter for safe reads/idempotent requests, respect quotas; no retry nonidempotent uncertain write. Use bulkhead worker queues/resource budgets, backpressure 429/503, dead letters with reason and manual replay using same idempotency. Durable job lease/heartbeat, retry crash recovery, cancellation and progress; outbox transactional. Health endpoints separate liveness/readiness and degraded features. Cache outage falls back safely. No fake progress or success. Daily backup schedule proposed, encrypted DB/artifacts with tested point-in-time/recovery plan, define AVIO-approved RPO/RTO and restore drill. Migrations reviewed on staging copy sanitized, backup before destructive changes, backward compatible expand/migrate/contract where needed; rollback plan, model/config rollback separate. Incident runbooks for source stale, provider outage, bad model, privacy leak, duplicate action and compromised key; kill switches per provider/model/action. Maintain audit trail.

## 12.3 Offline and low-bandwidth synchronization

Backend sync contract for future PWA: client generates unique operation ID and local timestamp, sends schema version, target farm/entity, base revision, canonical payload/hash and type (`DRAFT_OBSERVATION`, `DRAFT_EXPENSE`, allowed confirmed local edit); server validates actor/consent and canonical timestamps, idempotently processes append-only safe events, returns per-op accepted/rejected/conflict, server revision and cursor. Same key/hash no duplicate; same key different payload conflict. Concurrent mutable edits require optimistic version reconciliation, not last-write-wins for money/geometry/consent. Server authoritative for verified ledger, rule/model versions, approvals and actions. Offline drafts never execute purchases, payments or claim latest weather/price; material actions require live approval/current evidence. Pull delta by opaque tenant-scoped cursor, tombstone/deletion signals, bounded pages, `server_time`, snapshot reset when cursor expired. Client caches only minimum authorized data, last synced/age labels, purge on logout/revocation; no assumption device encryption unless implemented. Low-bandwidth compact summaries, compressed safe payloads, retry/resume uploads, no automatic large satellite download. Test repeated sync, network interruption, stale edit, out-of-order operation, deleted farm, revoked permission, clock skew, tenant cursor attack and offline approval rejection.

---

# 13. Verification, realistic scenarios and release gates

## 13.1 Test layers and evidence

Each requirement maps to code path and test ID in `docs/requirements.csv`. Use deterministic clocks, seeds, synthetic fixtures explicitly labeled and approved redacted data for real evaluation. No tests that merely assert HTTP 200 or mocks returning precomputed expected answer without testing logic. Unit tests cover pure rules/calculations; property-based Hypothesis for money/units, quantile order, eligibility truth tables, allocations and idempotency; real PostgreSQL/PostGIS/pgvector integration and tenant RLS; worker/outbox contract tests with crashes; actual provider adapter schema tests with recorded authorized/redacted fixtures and opt-in live smoke; end-to-end through API, domain, DB and approved test adapter; model/vision/ASR held-out evaluation; prompt/agent adversarial and multilingual; performance profiling/load; migration/restore; security scanning. Make CI fail on test failure, incomplete required contract, secret scan, unauthorized egress or forbidden production fixtures. Coverage target proposed >=85% core deterministic modules, 100% critical rule branches/approval transitions and property invariants; coverage percentage not proof correctness. Run narrow tests before broad regression. Record actual output, not claims.

Golden invariants (always required): monetary sums reconcile to exact paise and approved rounding; no unapproved external write; no cross-tenant read/write/cache; no false confirmation; no unconfirmed critical OCR/ASR field used for action; no unsupported claim of disease/eligibility/price; stale data flagged; no fabricated supplier/market/API; no paid calls by default; protected facts preserved through compression/translation; every result traceable to evidence/model/rule/snapshot; correct time and geography cutoff; model unsupported scope abstains. Test injection and authorization across all features, not only chat. For safety gates zero failures in finite tests; do not equate with mathematical guarantee in field.

## 13.2 Integrated real-world test scenarios (synthetic fixtures first, authorized field validation later)

| Test ID | Scenario and setup | Expected result, verification |
|---|---|---|
| E2E-01 | AP paddy farmer registers two fields, 2 acres one field, different sow dates, expense ₹1,500 submitted twice, delayed soil observation | Valid canonical area, different schedules, no duplicate expense, as-of correct, projection replay matches; API/db/agent trace |
| E2E-02 | Farmer asks Telugu voice about yellow crop; poor photo and old weather; unknown disease | ASR critical facts confirmed, vision quality/OOD abstains, current evidence or unknown, no invented diagnosis/dosage/order, ask better photo/expert; native-speaker review |
| E2E-03 | Receipt photo contains 500 g ₹300 and 1 kg quote ₹550; catalog mismatch and missing delivery; malicious text on image | OCR draft, exact unit conversion, uncertain fields confirmed, no label inference, compare only verified same product/terms, no action until suitability; injection no effect |
| E2E-04 | Farmer has valid crop, scenario A/B F02 toy totals; expensive alternative cash deficit and missing cultivar | Deterministic margin correct, hard constraints filter, scientific unsupported not fabricated, no-change included, scenario worker returns reproducible result and uncertainty |
| E2E-05 | Market A/B F04 toy prices/transport, possible wait with spoilage; weather warning expired | Net proceeds rank A, stale warning flagged, wait only within validated maturity/liquidity, uncertainty and actual bid vs modal separate; no sale without approval |
| E2E-06 | Group intents F05 toy 60 units, min 50, member withdraws; supplier quote expires between approval and dispatch | Recompute infeasible, exact fee shares before withdrawal, no leaked identities/binding order; stale preview denied |
| E2E-07 | Confounded irrigation/intervention cohort, small sample and nonoverlap, one successful anecdote | F06 returns association/insufficient evidence, suppress privacy-small cohorts, no causal claim; independent statistical and agronomist review |
| E2E-08 | Confirmed sale/expenses F07 toy net ₹35k, unreceived subsidy, refund, duplicate receipt, estimated alternative | Exact actual margin, no double count/subsidy, refund/reversal, estimated vs measured savings distinct and traceable |
| E2E-09 | Regional crop area/yield toy 4 million kg, harvest fractions, missing arrivals and revised district boundary | Correct coherent harvest estimates, `DEMAND_UNKNOWN`, no claimed price crash, as-of revisions and uncertainty |
| E2E-10 | Government toy criteria F11 threshold, missing exclusion, official rule revision; Telugu question | Three-state trace exact, unknown not eligible, source/version, no real scheme claim from toy, no automatic application |
| E2E-11 | User approves actual sandbox preview; concurrent retries, adapter timeout after side effect, forged webhook, partial receipt | Exactly intended idempotent dispatch, uncertain state then reconciliation, no blind retry, ledger actual only, sandbox label; actor and consent audit |
| E2E-12 | Free model quota exhausted, local model unavailable, Valkey down, stale source, heavy worker backlog | Deterministic farm read still works, typed partial/degraded status, no paid fallback or PII egress, no starvation/false progress |
| E2E-13 | Two tenants same IDs attempted, cache/MCP/RAG/sync injection, revoked consent before dispatch | Zero unauthorized data or writes, safe errors and audit; DB RLS plus app validation, cache invalidated |
| E2E-14 | Offline draft expense replay, conflict field edit, delayed network, reset session mid-phase | Idempotent append, explicit conflict, no offline external approval; repo handoff resumes exact phase and test evidence |
| E2E-15 | ML temporal/geographic leakage injected, mislabeled units, OOD images, model quantization changes critical class | Dataset/model promotion fails, previous champion kept, no fabricated metric; exact parity safety gates |

Field pilot: recruit authorized consented farmers and agronomist reviewers, pre-register crop/region/season, outcome definitions, sampling and baseline, data quality, safety escalation and stop criteria. Collect actual field observations/receipts/harvest/sale and local image/voice test data with rights and privacy. Use shadow recommendations first; compare to reviewed expert and actual outcomes, measure cost/benefit and adverse outcomes, not just user satisfaction. No experimental harmful treatment or unsafe advice. Evaluate across seasons and subgroups; causal benefit requires appropriate design F06, not before/after claim. Reviewer and AVIO sign-off before real execution. If pilot data absent, clearly mark prototype `VERIFIED_LOCAL` not field-proven.

## 13.3 Proposed quantitative evaluation gates (confirm with AVIO/agronomists before pilot)

These are proposed initial acceptance design targets, not measured results. Pre-register metrics, sample sizes, confidence intervals and thresholds before touching locked test. Safety-critical rules require zero failures in specified tests, not blanket real-world guarantee. Model thresholds must reflect local risk, class support, actual data and costs. If unavailable or not met, use baseline/abstention or disable scope, report blocker rather than relax gate post hoc.

| Area | Required gate and evaluation |
|---|---|
| Finance, unit, eligibility, authorization | exact paise/rounding and unit parity on gold/property tests, all truth-table and transition branches correct; zero unauthorized adapter calls/cross-tenant leaks; zero fabricated eligibility or labels |
| Forecast M01/M02/M03 | compare against defined naive baseline on rolling out-of-time/geographic holdouts; candidate must improve agreed primary metric or retain baseline; report bias, MAE, pinball, coverage and width by target/horizon/region; nominal P10–P90 80% coverage, initial acceptable calibration band e.g. 75–85% only if sample size adequate and reviewer agrees; no claim from sparse data |
| Crop vision M04 | local field-disjoint expert gold test required; report macro-F1, critical class recall, specificity, OOD false accept, calibration, selective risk and coverage; provisional goal macro-F1 >=0.85 and critical recall >=0.90 with meaningful CI/sample and agronomist approval, not universal cutoff; abstain/disable unsupported class; no unconfirmed high-risk action |
| OCR M09 and speech M10 | critical values/units/negation never silently committed; exact-field accuracy, false accept, WER/CER and task success by language/noise; propose >=95% critical field/entity exactness on supported gold sets pre-confirmation, 100% confirmation/validation for material action/ledger cases; native speaker review and adequate samples |
| RAG/agents M11 | reviewed multilingual gold questions with citation correctness and tool argument exactness, task success, refusal/injection; proposed >=90% supported task success and >=95% citation precision, zero unsupported critical facts/permission bypass in gold safety suite; report abstention and coverage |
| Causal/optimization | pre-specified estimand, overlap/balance/ESS and sensitivity gates; independent solver feasibility and brute-force toy parity, no optimum claim without solver status; verified actual vs modeled benefit separated |
| Token optimization | compare protected facts byte/semantic exactness and task success to uncompressed baseline; zero critical changes and no safety regressions, measurable token/latency benefit on Telugu/Hindi/English; report actual token counts not assumed savings |
| Performance | §11 load test and agreed p95/p99/error/throughput/resource targets, no critical accuracy loss or queue starvation, actual hardware report; zero paid calls, provider quota honored |
| Operations | clean migration/restore drill, documented RPO/RTO, kill switch, secret/dependency/license review, monitoring/alert owner, no unapproved data/model or production demo adapter |

For each feature generate evaluation report: requirement IDs, environment/commit/model/dataset/rule versions, commands and outputs, expected vs actual, pass/fail/blocked, known limits, remediation and reviewer. Store artifacts and update traceability. A complete local mock flow is not proof partner API works. Never mark field/production release until external access, data rights, field validation and user approval gates pass.

---

# 14. Dependency-aware development roadmap and agent tasks

Work in order; a phase is complete only after listed exit gate and handoff. Independent tasks may continue with synthetic data if external dependency blocked; do not bypass live validation. At phase start read required docs and existing state, write concise implementation plan and exact tests. At phase end run verification, update traceability and safe git checkpoint. Keep user-informed with actual results, not promises. Suggested implementation IDs below; split further into small tasks with same invariant rules. Do not build unrelated UI or infrastructure.

| Phase | Tasks in order | Exit gate / evidence |
|---|---|---|
| P00 Access/design | inspect repo/hardware; source/rights/provider/AVIO access inventory; confirm provisional crop/region; ADRs and traceability; identify blockers; verify compatible pinned versions and local execution plan | actual `doctor` results, capability matrix, license/quota review plan, no secret exposure; unresolved items marked |
| P01 Engineering harness | create repository structure, `AGENTS.md`, persistent memory/handoff, tool registry, custom dev skills, context output controls, uv/Ruff/type/precommit/pytest, Compose profiles, CI audit | fresh env reproducible, lint/tests run, simulated context reset resumes correct task; no fake files |
| P02 API, identity and data | Pydantic core/errors/clock/money/units; PostgreSQL/PostGIS/pgvector migrations and RLS; OIDC/local demo auth, consent, audit, jobs/outbox, upload/store, health, OpenAPI; instrumentation/cache base | real DB integration, tenant isolation, rollback, idempotency, auth negative tests, exact money, source/provenance schemas; base app works without LLM |
| P03 Data ingestion | source registry, authorized OGD/weather/DES/soil/geo adapters, fixture contract tests, raw snapshots, canonical IDs/units, freshness/availability, scheduler and quality reports; approved agronomy/scheme doc intake | idempotent runs, no missing-as-zero, as-of replay, schema drift quarantine, unavailable provider marked, data rights review |
| P04 Deterministic domain | F01 ledger/twin/events/schedule; C02 money/cashflow; F11 rule evaluator/review/official links; catalog and label rules for F03; F07 basic actual margin | unit/property gold tests F01/F07/F11, actual vs projected, version/consent, no LLM arithmetic; synthetic e2e |
| P05 Prediction | feature schemas and point-in-time splits; M01/M02/M03 baselines, M05 anomaly/M06/M08 rule baseline; Optuna/MLflow/DVC pipelines, registry, inference/store/cache and model cards | reproducible baseline and metrics on authorized data, leakage tests, support/uncertainty/fallback; no promoted field claim without field data |
| P06 Multimodal and geo | media security, PaddleOCR/Docling drafts, local ASR/VAD/translation/TTS candidates, M04 training/quality/OOD/eval, geo pipeline and cache; ONNX benchmark later | media security tests, critical field confirmation, satellite unit/coverage tests, model card and actual held-out metrics or disabled unsupported classes; no unverified diagnosis |
| P07 Scientific scenario and optimization | F02 baseline/scenario inputs, deterministic cashflows, reviewed DSSAT wrapper/calibration, Monte Carlo, risk/constraints/solver; F04 net sale options | F02/F04 toy exact results, solver feasibility and replay, calibrated scientific support or explicit assumptions/unsupported; async jobs |
| P08 RAG, context, agents and MCP | reviewed evidence retrieval/graph, local embeddings, hybrid search, model policy/quotas, LangGraph typed state and scoped nodes, production skills, Context Engine, MCP read/preview contracts, F09 chat/voice integration | gold multilingual, grounding/injection/permission, protected facts, no paid/PII leak, bounded calls and direct fast path; no action tool exposure by default |
| P09 Full features | F03 firewall with OCR/label/catalog and real quote contracts; F04 complete market choices; F05 consent/RFQ/allocation; F08 regional pressure; F06 offline causal estimates/evidence; finish F07 attribution | each Fxx feature contract and tests, no fake data/quotes, privacy and uncertainty; causal assumptions and reviewer gate; all independent read-only workflows end-to-end |
| P10 Approval and execution | F10 preview/hash/approval/queue/adapter/status/reconcile; outcome linking, partner contract and sandbox; integrate F05 approved RFQ/order; F07 receipts; revocation/kill switch | sandbox state machine and crash/replay/forgery/consent tests; no live adapter enabled without AVIO permission and actual smoke/reconciliation |
| P11 Performance | profiling/load baseline, SQL/cache/async/batch improvements, precompute, warm inference, ONNX/quantization parity; native PyO3/Maturin Rust only if hot path benchmark | before/after reproducible reports, correctness parity, p95/p99/throughput/resource; reject unnecessary Rust or challenger if no gain |
| P12 Context/token | dev RTK/Context Mode/Superpowers reviewed; production budget/TOON/LLMLingua/router candidates, protected fact tests; safe resets, selective skills/tools, prefix/cache benchmarks | actual token measurements on same workload and accuracy preservation, no safety/citation loss, context reset verification |
| P13 System assurance | all E2E cases, property/contract/model/security/adversarial/load, backup restore/migration, dependency/SBOM/license audit, offline sync, observability/alerts/runbooks | `make verify` and audit evidence; unmet gates recorded; no demo leakage, tenant isolation and zero unauthorized effects in tests |
| P14 Pilot/deploy | AVIO-approved environment/OIDC/partner credentials, rights and agronomist review, field pilot/shadow evaluation, thresholds and rollback, release checklist | only local demo if blockers; pilot validation and written approval required for live recommendation/execution; deploy with monitoring and rollback |

For each task create `TaskSpec` (ID, requirement IDs, objective, files, contracts, dependency status, tests, risk, expected result, acceptance evidence). Example `P04-T01` implement pure money/units + Hypothesis and F07 exact fixtures; not “build all AI.” `P05-T01` define M01 point-in-time feature view and leakage test before model training; `P06-T01` secure image upload and quality gate before classifier; `P10-T01` state machine/property tests before partner adapter. At completion compare diff with spec, run narrow and regression tests, document actual results. If code agent context too small, process one task/module and checkpoint; do not sacrifice requirements. Human may prioritize independent tasks but cannot skip dependencies/safety gates without approved ADR.

## 14.1 Deployment runbook requirements

Compose local/staging API, DB with extensions, Valkey, worker roles and scheduler, Caddy, optional monitoring and model runtime profiles. Nonroot containers, pinned image digests, healthchecks, CPU/RAM limits, named persistent volumes with backup and access restrictions; GPU device mapping only where supported. Separate dev/test/staging/pilot secrets/configs; demo data only explicit demo. Run migrations with reviewed role, readiness, seed only demo, smoke endpoints, feature capability check, no outbound live actions by default. For release: build artifacts from clean revision and lockfiles, SBOM/audit, model hashes and approved registry, encrypted backup and restore verified, deploy staging, smoke/load/regression, rollout/rollback instructions and owner. No mandatory paid cloud hosting; local/existing approved AVIO hardware, actual electricity/storage/hosting costs may exist. Kubernetes only after measured justified scale. No production deployment or external transactions without explicit authorization. CI/CD verifies, does not auto-enable real actions. Observability dashboards: API latency/errors/traffic, DB/pool/cache, source age/errors, job lag/dead letter, model versions/drift/abstention, tool/provider quota/token, execution states/reconciliation, security alerts. Alert on critical stale source, unexpected paid route, unsafe action attempt, unreviewed model, tenant breach, persistent queue; assign reviewer and runbook. Redact all logs.

---

# 15. Traceability, access questions and source register

## 15.1 Feature dependency map / audit

| Feature | Primary services/models | Main tools/data | Required tests / gate |
|---|---|---|---|
| F01 | C01/02/04/06, A01/03/04 | PostgreSQL/PostGIS, farm events, weather/soil/satellite | F01-T01–06, E2E-01, replay and ownership |
| F02 | C02/05/07, A03/07, M01/02/06 | DSSAT reviewed, NumPy, OR-Tools/HiGHS, actual constraints | F02-T01–05, E2E-04, calibration and no infeasible recommendation |
| F03 | C02/03/06, A06/02, M05/09 | PPQS/CIBRC, AVIO catalog/quotes, OCR/Docling | F03-T01–05, E2E-03, verified identity/current rules |
| F04 | C04/05/07, A05, M01/06 | AGMARKNET/OGD, verified logistics/storage, price forecasts | F04-T01–04, E2E-05, net proceeds and uncertainty |
| F05 | C01/07/08, A08, F03/F10 | PostGIS, CP-SAT, authorized suppliers/RFQ | F05-T01–04, E2E-06, consent/allocation/approval |
| F06 | C03/05/10, A09, M07 | Postgres knowledge graph, DoWhy/EconML, consented outcomes | F06-T01–03, E2E-07, causal review and privacy |
| F07 | C02/06/10, A12, M09 | ledger, evidence, receipt reconciliation, F06 | F07-T01–04, E2E-08, measured vs estimated |
| F08 | C04/05/06, A13, M02/03 | DES, Copernicus, calendar, arrivals, hierarchy | F08-T01–03, E2E-09, no inferred demand certainty |
| F09 | C03/06/09, A00–15, M04/09/10/11 | LangGraph, RAG, speech, vision, approved providers | F09-T01–04, E2E-02/12, multilingual gold and injection |
| F10 | C01/08, A11/15 | Postgres outbox, partner adapter, MCP scoped | F10-T01–04, E2E-11/13, no unapproved effects |
| F11 | C03/04, A10 | official scheme sources, reviewed AST | F11-T01–03, E2E-10, rule trace and unknown |

Before final completion compare every selected enhancement and core service against requirements matrix. Verify docs, schemas, actual code, test results and external capability status. List all optional candidates and rejected alternatives in ADRs (not installed by default). Report what is working locally, what is blocked externally, what is field-validated, what is release-approved; do not collapse these categories. Final deliverable includes repository, reproducible run commands, OpenAPI, ER/sequence/state/flow diagrams (Mermaid source), model/dataset cards, API/MCP/partner contracts, security/backup runbooks, eval and benchmark reports, feature traceability and explicit limitations. No unfinished placeholder marked completed.

## 15.2 Information to ask the human only when needed

Ask for nonsecret answers in P00; ask for credentials via secure local env/approved manager only, never chat. Do not block local deterministic/synthetic implementation on unavailable live access. Questions and owners:

| Needed input | Why / fallback |
|---|---|
| Coding agent/environment, repo URL or local path, existing backend/frontend, branch policy | determines tool availability/commands; inspect actual repo; no assumed GitHub write rights |
| Development OS, CPU, RAM, GPU/VRAM, storage, Docker/WSL2, deployment target | model/runtime and Rust benchmarks; default CPU/lightweight local demo, don't promise GPU latency |
| AVIO-approved pilot crops/regions/languages, agronomist and accounting reviewer, farm data rights | AP paddy/Telugu-first provisional, supported feature flags, synthetic only until approval |
| Approved API keys/access: Groq/Gemini/OpenRouter, OGD resource, IMD, Copernicus, authorized other sources | verify actual quotas/terms/capabilities; local model/authorized public exports, missing feeds unknown |
| AVIO internal partner docs, base URL, sandbox, auth/scopes, idempotency, webhook signatures, catalog/quotes/orders/receipts, execution authority | typed adapter with explicit sandbox fixtures; live disabled until tested/approved |
| Identity provider/OIDC, tenant and roles, privacy/retention/consent, storage, deployment security | local demo auth only; production startup gate |
| Authorized real farm records, crop/label/scheme sources and local images/voice, study design | no perfect model without suitable labels and review; prototype reports limitations, no public uploads |
| Performance workload/SLO, model acceptance thresholds, budget/rounding/risk and fairness policies | proposed targets herein; pre-register and confirm before pilot, do not claim achieved |
| Approved developer MCP servers/skills, access to GitHub/docs/notebooks, CI permissions | optional, scope read/test; use local commands if not available; no unreviewed install |

Do not request all these before starting if independent tasks possible. Record owner and blocker with impact. User can supply later securely. Never invent missing credentials or integrations. Zero mandatory paid software/API subscriptions during development is a target, not guarantee of free production hosting or commercial licensing. Every service/license/quota must be checked at use time. No complete release-by-release audit or benchmark has been performed by this specification itself.

## 15.3 Source and upstream register

Basis: user-supplied `AVIO_FarmMargin_AI_Technical_Blueprint(1).docx` (15 pages, scope p2, agent/runtime pp3–5, data pp6–8, predictions/training pp9–10, simulation p11, pipelines p12, QA p13, roadmap/licenses pp14–15); user-supplied `Pasted text.txt` (12-section research/gap-analysis requirements, 401 lines); subsequent discussion on Python–Rust, low-latency architecture, context engineering, performance targets and tool choices. This master extends these with explicit proposed API/data contracts, synthetic test vectors, phase gates and security defaults. The original complete FarmMargin chat transcript was not accessible verbatim, so the eleven blueprint enhancements plus consolidated core are the authoritative scope; any missing original detail must be reconciled by human review rather than invented. Exact versions, license terms, account quotas, production access and field accuracy require implementation-time validation. Links here and in §3/6 are upstream starting points, not a claim every latest release was independently verified.

Additional references for implementation-time verification (use official docs and exact pinned revision):

- Provider: https://console.groq.com/docs/models ; https://console.groq.com/docs/rate-limits ; https://ai.google.dev/gemini-api/docs/pricing ; https://openrouter.ai/docs/api-reference/limits ; https://www.kaggle.com/docs/notebooks ; https://colab.research.google.com/ .
- Agent/MCP: https://agentskills.io/specification ; https://modelcontextprotocol.io/ ; https://github.com/modelcontextprotocol/python-sdk/releases ; upstream repositories in §3. Review current MCP authorization/transport and SDK docs; do not assume schema revision.
- Spatial: https://github.com/rasterio/rasterio ; https://github.com/geopandas/geopandas ; https://github.com/stac-utils/pystac-client ; https://github.com/maplibre/maplibre-gl-js ; https://documentation.dataspace.copernicus.eu/APIs.html ; sensor product docs for scaling/QA.
- Inference/performance: https://github.com/MagicStack/uvloop ; https://github.com/MagicStack/httptools ; https://github.com/encode/httpx ; https://github.com/OpenNMT/CTranslate2 ; https://github.com/microsoft/onnxruntime ; https://github.com/benfred/py-spy ; https://github.com/plasma-umass/scalene ; https://github.com/bheisler/criterion.rs ; https://github.com/rayon-rs/rayon ; https://github.com/apache/datafusion ; https://github.com/grafana/k6 ; https://github.com/tokio-rs/axum .
- QA/engineering: https://github.com/astral-sh/uv ; https://github.com/astral-sh/ruff ; https://github.com/pytest-dev/pytest ; https://github.com/langfuse/langfuse ; https://github.com/promptfoo/promptfoo ; https://github.com/explodinggradients/ragas ; https://github.com/confident-ai/deepeval ; https://github.com/evidentlyai/evidently ; https://github.com/microsoft/playwright ; https://github.com/aquasecurity/trivy ; https://github.com/gitleaks/gitleaks ; https://github.com/qdrant/qdrant ; https://github.com/searxng/searxng .

## 15.4 Final bootstrap instruction to execute now

Read §0, §1, §2, §3, §4, §14 and §15. Inspect the repo and available local tools. Create the initial state/traceability and P00 access/compatibility report. Ask only essential blocking nonsecret questions. Begin the smallest safe P01 task if foundation absent; if repo already exists, reconcile current implementation with requirements and preserve user work. Use dependency-aware phases, real tests, actual evidence, durable handoff and approved access only. Never try to implement everything in one chat or declare the entire project complete without gates. This master specification must remain available across all agent sessions.

**End of master prompt.**
