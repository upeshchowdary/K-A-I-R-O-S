---
name: financial-correctness
description: Enforce integer-paise / Decimal money arithmetic, unit parity, immutable reversal ledgers, and basis separation.
version: "0.1.0"
review_status: UNREVIEWED_LOCAL_DRAFT
scope: development
---

# financial-correctness

## Purpose & Activation
Activate for all ledger, margin, cashflow, quote comparison, collective cost allocation, or attribution calculations (`C02`, `F02`, `F03`, `F04`, `F05`, `F07`). Do **not** activate for non-monetary string validation (`data-validation`).

## Required Inputs
- `docs/MASTER_SPEC.md` §1.3, §5.2, §8 (`F02`, `F03`, `F04`, `F05`, `F07`, `C02`)

## Procedure
1. Represent INR internally in integer paise (`int`) or `Decimal` with documented rounding at transaction boundaries only; never use `float` for money.
2. Normalize quantities (`1 quintal = 100 kg`, `1 acre = 0.40468564224 ha`) before unit-cost division (`delivered_unit_cost = total_delivered_cost / verified_quantity`).
3. Subtract spoilage/storage loss from mass **before** multiplying sale price; never double-count transport/grade fees.
4. Separate cash basis, economic basis, loan principal, and unreceived subsidies; correct posted records only via append-only reversals.
5. Distribute odd-paise collective residuals deterministically so shares sum exactly to invoice total.

## Permitted Development Tools
- `pytest`, `hypothesis` property tests, exact synthetic gold fixtures (`F02-T01`, `F05-T01`, `F07-T01`)

## Output & Evidence Contract
- Exact paise parity and Hypothesis conservation tests passing with zero float drift.

## Invariants
- Zero floating-point INR totals (`MASTER_SPEC.md` §5.2).
- Never count unapproved/unreceived subsidy as realized cash.

## Abort & Escalation
- Reject zero/missing net weight or incompatible units; escalate unconfirmed AVIO rounding policy in `.agent/BLOCKERS.md`.

## Activation Examples
- **Positive:** Implementing `line_total_paise` (`C02`) or odd-paise residual split (`F05-T02`).
- **Negative:** Validating an ISO timestamp (`data-validation`).
