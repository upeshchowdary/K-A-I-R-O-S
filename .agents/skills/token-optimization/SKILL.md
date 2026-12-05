---
name: token-optimization
description: Benchmark prompt/tool token reductions against an uncompressed baseline with zero protected-fact or safety loss.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# token-optimization

## Purpose & Activation
Activate during `P12` or when evaluating terminal-output reducers (`RTK`), `Context Mode`, or prompt compression (`TOON`, `LLMLingua-2`). Do **not** activate for basic context-loading hygiene without benchmarks (`context-engineering`).

## Required Inputs
- Uncompressed baseline workload and protected-fact parity test suite (`MASTER_SPEC.md` §7.5, §13.3)

## Procedure
1. Establish an uncompressed baseline measuring actual token counts, latency, and task accuracy across Telugu/Hindi/English.
2. Apply candidate optimization strictly to non-critical narrative or repetitive tabular prompt sections (keep APIs/MCP JSON).
3. Assert 100% byte/semantic preservation of protected values, units, negations, and citations.
4. Promote only if measured benefits hold without safety or accuracy regression.

## Permitted Development Tools
- Controlled benchmark harness, `pytest` parity tests, tokenizer counters

## Output & Evidence Contract
- Comparative before/after measurement report under `artifacts/` with exact sample sizes and token counts.

## Invariants
- Never claim percentage token savings without a controlled experiment (`MASTER_SPEC.md` §7.5).
- Never enable prompt compression on legal label rules, approvals, or financial totals.

## Abort & Escalation
- Disable compression immediately if any protected fact, negation, or citation is altered.

## Activation Examples
- **Positive:** Comparing prompt tokens of `TOON` vs `JSON` on synthetic mandi tables in `P12`.
- **Negative:** Reading `.agent/STATE.md` at session start (`session-handoff` / `context-engineering`).
