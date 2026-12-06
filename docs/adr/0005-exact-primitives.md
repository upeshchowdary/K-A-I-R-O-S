# ADR-0005: Exact shared numeric and result primitives

- Status: Implemented locally; accounting rounding still proposed, pending AVIO approval.
- Sources: master sections 1.3, 5.2, 8.12; Codex assignment CD-P02-01.
- Scope: pure functions and internal contracts only. No ledger posting, permission grants, external actions, or pilot enablement.

Money uses signed PostgreSQL-bigint-compatible paise, including explicit overflow checks. Reversing the minimum signed value is rejected because its positive counterpart cannot be stored. Aggregation uses Python integers and validates the final sum. Quantity is nonnegative; a negative price can represent a credit. Line totals multiply quantity by INR/unit and 100 exactly, then round once with ROUND_HALF_UP. This is a local synthetic policy, not accounting approval.

Decimal inputs accept bounded Decimal, integer or ASCII decimal text; floats, booleans, nonfinite values, mixed units, separators and unknown values are rejected. Limits are 38 coefficient digits, at most 30 fractional places, exponent at most 18, and magnitude below 1e19. Derived canonical values must also fit these bounds; over-precision is rejected rather than silently rounded. A fresh 96-digit working context makes supported multiplication independent of caller precision/rounding.

Canonical units: ha, kg, m, L. Factors: acre 0.40468564224 ha, quintal 100 kg, g 0.001 kg, cm 0.01 m, m3 1000 L. Bag conversion requires positive net kg and an evidence ID. That reference is a structural requirement; later application authorization/review must verify the referenced record. Manual/geodesic measurement source and original values are retained. No inferred package size, moisture basis, or area-to-volume conversion.

Purchase comparison INR/kg rounds to 18 decimal places (absolute rounding error at most 0.5e-18 INR/kg). Positive values below that resolution are rejected, not returned as zero. This comparison is not an authoritative posting total. Normalization itself does not round.

Frozen strict Pydantic models reject additional fields, retain missing values, normalize aware instants to UTC and validate quantile/bound ordering. Decision OK requires evidence available as of the result, explicit supported/permitted/fresh assertions, no missing required fields and no expired validity. These assertions are output contracts, not substitutes for policy checks. ActionOption is preview-only and cannot be executable.

Canonical encoding v1 sorts object keys, preserves sequence order, encodes Decimal as normalized strings and UTC with fixed microseconds, and rejects floats/unordered collections. It is project-specific, not RFC 8785. Hash only validated typed payloads: Decimal/string representations can otherwise coincide. Schema changes require a version/snapshot review.

Existing dependency versions were reused; no packages added. Reference behavior reviewed against [Pydantic strict mode](https://docs.pydantic.dev/latest/concepts/strict_mode/) and [Python Decimal contexts](https://docs.python.org/3.12/library/decimal.html#decimal.localcontext); installed behavior is covered by tests.
