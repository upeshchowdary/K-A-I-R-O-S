# IN-AP 2014–2025 Historical Backfill & Candidate Alias Table (`PENDING`)

> **Approval Gate:** The active production alias table [IN-AP.yaml](file:///C:/Users/UPESH%20CHOWDARY/Desktop/001/.worktrees/backend/data/reference/market_aliases/IN-AP.yaml) (`APPROVED`, `entries_sha256: 55ab917a66ea42a8463556479a8801550b2f30b257166d02a4d5e58354bc93c1`) remains untouched and active for `2025–2026` ingestion. The expanded candidate table [IN-AP.candidate-2014-2025.yaml](file:///C:/Users/UPESH%20CHOWDARY/Desktop/001/.worktrees/backend/data/reference/market_aliases/IN-AP.candidate-2014-2025.yaml) is strictly **`PENDING`** until the owner explicitly approves its exact `entries_sha256` below.

## 2026-12-07 candidate validation decision

**Hold the historical candidate.** The production resolver accepts the approved snapshot. A dry run with the candidate preserves all 729 production entries and adds 11 district aliases. It resolves all 13 district names from the 2014 era and the cached AGMARKNET directory's 28 districts and 220 district-scoped markets. These results cover names and current reporting scopes only.

All six supplied historical lookups returned `UNMAPPED_ALIAS`:

| Reported district | Reported market |
| --- | --- |
| Kurnool | Atmakur (Nandyal District) APMC |
| Visakhapatnam | Araku Valley APMC |
| Prakasam | Markapur APMC |
| Chittoor | Tirupati APMC |
| East Godavari | Amalapuram APMC |
| Guntur | Narasaraopet APMC |

The handoff identifies these failures under owner checks 6 and 8. The full numbered acceptance checklist is outstanding. No candidate has been certified for historical ingestion. The Tirupati example also needs a reviewed canonical market target. The district department documents a marketing office at Mango Market Yard and several distinct markets. That address alone cannot establish the historical row's market identity. [District marketing department](https://tirupati.ap.gov.in/agricultural-marketing-department/)

From the backend worktree, run `uv run python scripts/validate_candidate_aliases.py`. The command reads `artifacts/ogd_history/agmarknet_v1_filters.json`, prints the computed candidate hash and failures, and exits 1 for this candidate. The validator has no promotion operation. The archived approved table is `data/reference/market_aliases/history/IN-AP.55ab917a66ea42a8.yaml`. An explicit `--restore-approved` verifies the archive and atomically replaces the active table. The rollback drill used a temporary destination.

The historical fetcher is a prototype. Its first page is capped at 500 records, its duplicate set lasts one process, and its scan starts January 1, 2014. Its checkpoints cannot establish complete daily coverage or justify NOT_REPORTED. Production backfill requires pagination, durable replay, the June 2 start boundary, and the six-state coverage contract.

## 1. Hashes & Summary Counts

| Metric | Approved Baseline (`IN-AP.yaml`) | Candidate Table (`IN-AP.candidate-2014-2025.yaml`) |
| :--- | :--- | :--- |
| **Approval Status** | `APPROVED` (untouched) | **`PENDING`** (refused by live loader until approved) |
| **`entries_sha256`** | `55ab917a66ea42a8463556479a8801550b2f30b257166d02a4d5e58354bc93c1` | `09a91b308fbf1d842dd073e1e67689fbb64ccbcddd451d8945a3bb1e21fd9469` |
| **Total Mapping Entries** | `729` | `740` (`+11`) |
| **Changed Existing Mappings** | — | `0` (all `729` existing entries preserved verbatim) |
| **Historical market counterexamples unresolved** | Outside approved scope | 6 of 6 |

## 2. Newly Discovered Aliases (`+11` Historical & Official District Spellings)

Added from official Agmarknet 2.0 reference filters (`api.agmarknet.gov.in/v1/daily-price-arrival/filters`, `200 OK`) and historical boundary eras ([IN-AP-district-eras.yaml](file:///C:/Users/UPESH%20CHOWDARY/Desktop/001/.worktrees/backend/data/reference/admin/IN-AP-district-eras.yaml)) spanning the `2014–2022` (`13` districts), `2022–2025` (`26` districts), and `2025-12-31+` (`28` districts) boundaries:

| Alias Added | Canonical Target ID | Rationale / Source Evidence |
| :--- | :--- | :--- |
| `Anakapalli` | `IN-AP.anakapalli` | Official 2022–2025 spelling (`IN-AP.yaml` previously mapped only `Anakapally`) |
| `Chittoor` | `IN-AP.chittoor` | Official/historical spelling (`IN-AP.yaml` previously mapped only `Chittor`) |
| `Dr. B. R. Ambedkar Konaseema` | `IN-AP.dr-b-r-ambedkar-konaseema` | Official gazette spelling (`IN-AP.yaml` previously mapped only `Dr.B.R.A.Konaseema`) |
| `Kadapa` | `IN-AP.ysr-kadapa` | 2014–2022 official name in `IN-AP-district-eras.yaml` (`Cuddapah` & `YSR Kadapa` already mapped) |
| `Konaseema` | `IN-AP.dr-b-r-ambedkar-konaseema` | Short 2022–2025 district spelling in AGMARKNET filters |
| `Sri Potti Sri Ramulu Nellore` | `IN-AP.sri-potti-sriramulu-nellore` | Spaced variant matching Wikidata / historical records |
| `Sri Potti Sriramulu Nellore` | `IN-AP.sri-potti-sriramulu-nellore` | Official AP gazette name (`IN-AP.yaml` had `Nellore` & `SPSR Nellore` only) |
| `Tirupati` | `IN-AP.tirupati` | Official 2022–2025 spelling (`IN-AP.yaml` previously mapped only `Tirupathi`) |
| `Vizianagaram` | `IN-AP.vizianagaram` | Official/historical spelling (`IN-AP.yaml` previously mapped only `Vijayanagaram`) |
| `Y.S.R.` | `IN-AP.ysr-kadapa` | Punctuated DoP / historical census variant |
| `YSR` | `IN-AP.ysr-kadapa` | Short 2014–2022 statistical variant |

## 3. Historical Data Availability, Gaps & Validation Results

1. **Active Local Cached AP Dataset (`artifacts/ogd_ap_365d.csv`):**
   - Verified **`50,062` rows** (`2025`: `1,273` rows; `2026`: `48,789` rows).
   - **Duplicates detected:** `57` repeated 6-tuple natural keys (`District, Market, Commodity, Variety, Grade, Arrival_Date`), deduplicated cleanly by content-addressed natural key logic.
   - **Min ≤ Modal ≤ Max price violations:** **`0`** across all `50,062` rows (`Rs./Quintal` -> canonical `INR/kg` integer paise / Decimal).
2. **Master Catalog Cross-Check (`agmarknet_v1_filters.json`, fetched live `2026-12-07`):**
   - Verified `28` AP districts, `220` AP mandis/markets (`100%` already represented in `IN-AP.yaml`), `609` national commodities, `2,154` varieties, and `18` grades.
3. **2014–2025 Bulk Backfill Execution Availability (Honest Gap Report):**
   - **`api.data.gov.in` (`35985678-0d79-46b4-9ed6-6f13308a1d24`, `9ef84268-...`, `35be999b-...`):** Upstream server repeatedly timed out (`ReadTimeout` at 12–45s across repeated attempts during this run; DNS resolved `164.100.61.198`). The resumable backfiller ([scripts/backfill_ogd_history.py](file:///C:/Users/UPESH%20CHOWDARY/Desktop/001/.worktrees/backend/scripts/backfill_ogd_history.py)) saved its checkpoint (`artifacts/ogd_history/checkpoints.json`) without fabricating or interpolating missing historical records.
   - **`api.agmarknet.gov.in/v1/daily-price-arrival/report`:** Returned `HTTP 400 TOKEN_OR_CAPTCHA_REQUIRED` (`"Captcha key and captcha value are required"`). Automated fetching was strictly halted in compliance with policy against bypassing anti-bot/CAPTCHA gates.
   - Full historical retrieval and leakage verification remain open. See the candidate validation decision above.

## 4. Historical District Mapping Decisions (`IN-AP-district-eras.yaml`)

- Pre-reorganization market rows (`2014–2022` `13` districts; `2022–2025` `26` districts) ALWAYS preserve original `reported_district` in `source_reported` lineage while attributing transactions to stable market identity (`canonical market_id`) -> current `2025-12-31` `28`-district map (`markets/IN-AP.yaml`). Boundary changes never rewrite historical price facts.
- Records prior to **`2014-06-02`** (undivided Andhra Pradesh) stay out of `IN-AP` automatic market attribution unless explicitly partitioned by pre-bifurcation Telangana vs residual AP scope.
