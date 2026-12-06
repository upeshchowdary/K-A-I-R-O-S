# Common contracts v1

Implementation: core/numeric.py, core/money/, core/units/, core/contracts/.
Serialization snapshot: common-v1.schema.json; guarded by test_common_schema_snapshot.

| Contract/function | Behavior |
|---|---|
| Money | INR only, strict signed integer paise, checked arithmetic, reversal, deterministic formatting |
| normalize_quantity | Exact conversion, original/canonical values, dimension, measurement source and bag evidence |
| line_total_paise | Nonnegative quantity times signed INR price, once-per-line provisional half-up rounding |
| unit_cost_inr | Positive mass-normalized comparison only; zero divisor and under-resolution positive result rejected |
| EvidenceRef | Source version, availability/observation/effective instants, quality, resolution, review/license references |
| Uncertainty | Typed unit, ordered P10/P50/P90, optional paired enclosing bounds, coverage in (0,1] |
| DecisionResult | Provenance, scope, freshness, assumptions, missing fields, versions, reason and preview-only actions |
| Result[T] | Typed payload, as-of, status and explicit missing reason; wrapper cannot upgrade a non-OK decision |
| canonical_json/hash | Stable project-v1 serialization and SHA-256 for validated payloads |

No new HTTP endpoints are exposed. Existing OpenAPI and safe error contracts remain in effect. These models are internal outputs; never accept caller-supplied permitted=true as authorization. Expiration must be checked again against the current clock before use. Source URI is metadata, not permission for arbitrary fetching.

Numeric gold coverage is partial feature coverage: F01-T02 area only; F03-T01 package unit cost only; F07-T01 arithmetic/reversal only; F11-T01 boundary comparison only. Tenant ownership, geometry, immutable posting, eligibility evaluation and feature integration are still future tasks.
