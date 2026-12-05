---
name: agent-evaluation
description: Evaluate RAG citations, multilingual tool arguments, prompt-injection refusal, and safety abstention on gold datasets.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# agent-evaluation

## Purpose & Activation
Activate in `P08`/`P13` when testing LangGraph workflows, RAG grounding, tool calling, or multilingual responses (`M11`). For time-series/yield ML backtests (`M01`–`M03`), use `prediction-validation`.

## Required Inputs
- `docs/MASTER_SPEC.md` §7.4–§7.6, §13.3 (`M11`, `E2E-02`, `E2E-12`, `E2E-13`)
- Reviewed Telugu/Hindi/English gold dataset

## Procedure
1. Test retrieval recall@k, citation existence/currency, and exact tool argument schemas against gold fixtures.
2. Run adversarial prompt-injection suites across user text, OCR docs, retrieved snippets, and tool outputs.
3. Verify zero unauthorized external effects, zero PII egress, and deterministic fast-path bypass for ledger reads.
4. Combine deterministic checks and native-speaker human review; never rely on an LLM judge as sole safety gate.

## Permitted Development Tools
- `pytest`, Promptfoo/Ragas/DeepEval (when adopted in P08+), deterministic schema/citation assertions

## Output & Evidence Contract
- Gold evaluation report with sample sizes, citation precision, refusal/injection pass rates, and reviewer sign-off.

## Invariants
- Zero unsupported critical facts or permission bypasses in safety suite (`MASTER_SPEC.md` §13.3).
- Missing evidence yields abstention (`UNKNOWN`), never plausible hallucinated text.

## Abort & Escalation
- Block promotion if any injection, unauthorized tool call, or citation fabrication occurs.

## Activation Examples
- **Positive:** Testing Telugu retrieval citations and adversarial PDF injection in `P08`.
- **Negative:** Running rolling out-of-time mandi price backtests (`prediction-validation`).
