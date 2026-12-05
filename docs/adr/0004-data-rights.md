# ADR-0004: External Data Rights, Provenance & Provider Access Policy

- **Status:** Proposed (Pending AVIO / Legal / Provider Verification); Local Foundation Enforces No Live Egress
- **Date:** 2026-12-05
- **Source:** `docs/MASTER_SPEC.md` §6.1, §7.5, §9.2, §15.2; `AVIO_FarmMargin_Antigravity_Stage_01_Prompt.md` §0.2, §3

## Context

Master §6.1 references public, government, research, LLM, and AVIO-internal data sources (`AGMARKNET/OGD`, `IMD`, `CDSE`, `DES`, `PPQS/CIBRC`, `myScheme`, `PlantVillage/PlantDoc`, `AI4Bharat`, `Groq`, `Gemini`, `OpenRouter`, `AVIO`). None are currently licensed, credentialed, or integrated in this workspace.

## Decision

1. **No Live Provider Calls in Stage 01:** Foundation code, imports, and tests must not make external network calls to data or LLM providers, nor assume credentials exist.
2. **Rights & Manifest Gate (Deferred to Codex `P03+`):** Every external source requires an explicit `data/manifests/<source>.yaml` entry documenting endpoint, authority, license, commercial redistribution rights, units, support geography, and egress allowlist before ingestion.
3. **Data Classification Default:** Remote free-tier LLM candidates remain restricted to `PUBLIC` or `SYNTHETIC` data only unless AVIO approves commercial terms and data processing agreements.
4. **Provisional Geography:** Andhra Pradesh / paddy / Telugu-first remains an unapproved provisional development fixture scope.

## Alternatives Considered

- Scraping unauthenticated portals or hardcoding guessed OGD/IMD/AVIO URLs: rejected per Master §0.1 and §6.1.

## Consequences & Open Approvals

- All external sources remain `NOT_INTEGRATED` in `docs/architecture/source-access-inventory.md`.
- **Pending AVIO/Legal Approval:** Commercial license clearance for datasets/weights, OGD/IMD/CDSE credentials, AVIO partner sandbox & API contract, and free-tier LLM data classification sign-off.
