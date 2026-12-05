---
name: context-engineering
description: Keep agent context narrow, externalize large outputs to artifacts, and preserve immutable protected facts without lossy compression.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# context-engineering

## Purpose & Activation
Activate when designing context recovery workflows, searching large files, or building `ContextBuilder` (`C09`). For measuring token reductions or compression ratios, pair with `token-optimization`.

## Required Inputs
- `AGENTS.md`, `.agent/STATE.md`, `docs/MASTER_SPEC.md` §0.3 & §7.5

## Procedure
1. Search with targeted pattern queries and bounded line ranges instead of loading entire specs or lockfiles repeatedly.
2. Store large sanitized command/test logs under ignored `artifacts/` and keep only concise summaries + paths in `.agent/`.
3. Separate immutable protected facts (amounts, units, dates, negations, IDs, restrictions, citations) from compressible narrative text.
4. Load only matched skills via `.agents/skills/INDEX.md` instead of reading all `SKILL.md` files.

## Permitted Development Tools
- Targeted file readers (`StartLine`/`EndLine`), `Select-String`/`rg`, `scripts/session_checkpoint.py`

## Output & Evidence Contract
- Bounded file reads, externalized artifact paths, and lossless protected-field checks.

## Invariants
- Never summarize or compress protected facts via an LLM (`MASTER_SPEC.md` §7.5).
- Never store hidden chain-of-thought in repo state files.

## Abort & Escalation
- If protected facts alone exceed context budget, split the task or checkpoint immediately via `session-handoff`.

## Activation Examples
- **Positive:** Loading only `§8` of `docs/MASTER_SPEC.md` when drafting `F01.md`–`F11.md`.
- **Negative:** Running a token-count benchmark comparing JSON vs CSV (`token-optimization`).
