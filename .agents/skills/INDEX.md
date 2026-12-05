# Development Skills Index & Activation Matrix (AG06)

> **Status:** 25 local reviewed-draft procedure guides (`UNREVIEWED_LOCAL_DRAFT` pending human review).  
> **Host Note:** Neither Antigravity nor Codex is assumed to auto-activate `.agents/skills/` dynamically unless host support is verified; agents consult this index first and load only the matched `SKILL.md` file(s) to preserve context budget.

## 1. Master Development Skill Catalog (25 Skills)

| Skill | Primary Phase(s) | Activation Summary |
|---|---|---|
| `backend-architecture` | `P01+` | Modular monolith boundaries, domain purity, shared `C01–C10` reuse |
| `plan-task` | `P00+` | Dependency-ordered `TaskSpec` decomposition and phase gates |
| `test-driven-development` | `P01+` | Failing test first, minimal fix, Hypothesis properties |
| `systematic-debugging` | `P01+` | Root-cause diagnosis from full error artifacts and regression tests |
| `verification-before-completion` | `P00+` | Post-final-edit verification, honest counts, no false green |
| `context-engineering` | `P01+`, `P08`, `P12` | Narrow reads, externalized `artifacts/`, protected-fact isolation |
| `token-optimization` | `P12` | Controlled baseline vs compressed prompt/CLI benchmarks |
| `session-handoff` | `P01+` | Non-secret state/evidence checkpoints and simulated/real context recovery |
| `mcp-security` | `P08`, `P10` | Curated allowlisted MCP schemas, server-resolved tenant/consent, injection tests |
| `dependency-auditing` | `P01+` | License/compatibility/digest verification, `uv.lock`, secret/CVE scans |
| `data-validation` | `P02+`, `P03` | Strict Pydantic schemas, `EvidenceRef` provenance, missing-not-zero, units |
| `prediction-validation` | `P05`, `P09` | Point-in-time cutoffs, leakage prevention, baseline comparison, calibration |
| `image-processing-validation` | `P06`, `P09` | Safe media decode, OOD vision abstention, OCR draft confirmation |
| `geospatial-optimization` | `P02+`, `P03`, `P06` | CRS/polygon validity, PostGIS GIST, chunked STAC/raster QA |
| `financial-correctness` | `P02`, `P04`, `P07`, `P09` | Integer paise / `Decimal`, unit parity, immutable reversals, basis separation |
| `agricultural-safety` | `P04`, `P08`, `P09` | Fail-closed `PPQS`/`CIBRC` rules, zero LLM dosages, `crop_support` abstention |
| `model-inference-optimization` | `P11` | Warm serving, ONNX/CTranslate2/quantization parity benchmarks |
| `performance-profiling` | `P11` | `py-spy`/Scalene/Locust baseline profiling before optimization |
| `rust-python-integration` | `P11` | Benchmark-gated PyO3/Maturin kernels with pure Python parity fallback |
| `async-programming` | `P02+` | Lifespan pools, bounded deadlines, non-blocking event loop |
| `database-optimization` | `P02+`, `P11` | Short transactions, SQL plans, RLS-first filtering, keyset pagination |
| `cache-management` | `P02+`, `P11` | Versioned Valkey keys, auth/consent recheck, graceful outage fallback |
| `agent-evaluation` | `P08`, `P13` | Multilingual RAG citation precision, tool exactness, injection refusal |
| `regression-testing` | `P01+` | Layered post-edit unit/property/contract/DB regression runs |
| `documentation` | `P00+` | Concise ADRs, feature contracts, traceability alignment |

## 2. Deliberate Collision & Disambiguation Rules

| Ambiguous Situation | Choose | Do NOT Choose (Why) |
|---|---|---|
| Slow SQL query vs slow Python loop vs slow Valkey lookup | `database-optimization` (SQL/indexes) or `cache-management` (Valkey keys/TTL) or `performance-profiling` (Python CPU flamegraph) | Do not invoke `rust-python-integration` until `performance-profiling` proves pure-Python CPU >=10–20% after SQL/cache fixes. |
| Evaluating ML price forecast (`M01`) vs RAG citation/tool agent (`M11`) | `prediction-validation` for `M01`–`M08`; `agent-evaluation` for `M11` RAG/LangGraph | Forecast leakage/pinball metrics differ fundamentally from LLM citation/injection suites. |
| Reading narrow context files vs measuring prompt compression ratio | `context-engineering` for bounded reading/artifacts; `token-optimization` for controlled token experiments | Never claim token-saving percentages from `context-engineering` habits without a `token-optimization` baseline experiment. |
| Receipt OCR bounding boxes vs satellite Sentinel-2 tiles | `image-processing-validation` for uploads/OCR/crop photos; `geospatial-optimization` for polygons/STAC rasters | OCR confirmation and OOD plant triage follow different safety rules than CRS/cloud-mask geometry. |
| Invoice/paise rounding vs generic schema fields vs pesticide label rules | `financial-correctness` (money/units/reversals), `data-validation` (schema/provenance), `agricultural-safety` (label/crop rules) | All three can co-activate on `F03`, but each owns a distinct invariant boundary. |
| Writing session checkpoint state vs authoring an ADR | `session-handoff` for `.agent/` checkpoints; `documentation` for `docs/adr/` and `docs/features/` | Handoff state tracks live revision/tests; ADRs record durable architectural decisions. |
