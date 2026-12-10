# F08 source and mapping approval request (DES APY web report)

**Status: PENDING. Nothing here is approved.** This is a candidate for the owner to review. The
F08 oversupply endpoint stays unbuilt, and every district version stays `INSUFFICIENT_EVIDENCE`
(see section 4).

- Generator: `scripts/build_des_web_mappings.py`. It is read-only analysis. Its outputs go under
  the git-ignored `artifacts/des_apy_web/mapping/`.
- Tests: `tests/unit/test_des_web_mapping.py`. They use synthetic labels and synthetic HTML only.
- Raw input: `artifacts/des_apy_web/2026-12-10/IN-AP_2015-2022_scrview.html`. It is git-ignored,
  sha256 `0a030a5ffaba73d1bc79581a6c9949d584239e15b139ea73715f66322dd937d5`, and is cited for
  provenance only. No value from the report is copied into the repo. This document gives counts
  only.

## 1. Candidate sources compared

| Source | Coverage (AP district APY) | Access | Rights / licence | Revision marker | Use |
|---|---|---|---|---|---|
| **DES web APY report** (Directorate of Economics and Statistics) | 2015-16..2022-23. 13 old districts through 2021-22, 26 districts in 2022-23 (plus one stray Annamayya 2021-22 row). | Direct government web report (HTML) | **UNKNOWN**: the page footer says "All rights reserved". No open licence is stated. | None. There is no final/provisional flag, so a figure may be revised without notice. | Candidate primary historical source, subject to the licence go/no-go |
| **data.gov.in OGD** resource `35be999b-...` (DES district-season APY) | 1997-98..2014-15 only. Only 2014-15 is usable post-bifurcation (662 rows, all `@2014`; see `.agent/STATE.md`). | Open API, key | GODL (open) | Last updated 2021-07-13 | Historical baseline only, for `@2014` versions |
| **UPAg** (Unified Portal for Agricultural Statistics) | District APY, plus an estimates endpoint (advance/final estimates). It is the only candidate for 2023-24 onwards. | API needs **login credentials**. None are configured. | To be read once the account exists | Estimates are labelled (to confirm) | **Needed for current seasons. Pending owner.** |
| **Dataful** | Repackaged DES/UPAg series | Third-party portal | Licence unknown. It is a derivative work. | Unknown | Cross-check only. Never a source of record. |
| **ICRISAT district-level database** | Historical district APY | Download | "All rights reserved" | n/a | **Not usable** |

## 2. Era mapping rules (as implemented)

1. **Resolution is by district version only.** A `(district label, agricultural year)` pair maps to
   `<district_id>@<era>` only through `AdminHistory` (`data/reference/admin/IN-AP-admin-history.yaml`)
   and `stats_mapping.resolve_region`. There is no name-only fallback across eras. Krishna 2020-21
   is `IN-AP.krishna@2014` and Krishna 2022-23 is `IN-AP.krishna@2022`: they are different
   territories, because Krishna@2022 lost NTR. They are never pooled.
2. **Agricultural year.** The year runs 1 Jul-30 Jun and must sit wholly inside ONE era.
   - The eras are 2014 (from 2014-06-02), 2022 (from 2022-04-04) and 2025 (from 2025-12-31,
     in force, 28 districts).
   - 2021-22 and 2025-26 straddle an era change and are quarantined.
3. **Label normalisation.**
   - The report's ordinal is stripped ("13. Krishna" becomes "Krishna").
   - The year cell "2015 - 2016" becomes "2015-16". Any other year format is rejected, not
     repaired.
   - Spellings resolve only through reviewed aliases already in `AdminHistory`: "Ntr",
     "Spsr nellore", "Visakhapatanam", "Kadapa", "Konaseema", "Anantapur". No reference data was
     added.
4. **One primary reason per pair**, in this precedence: `BAD_CROP_YEAR`, `BEFORE_FIRST_ERA`,
   `UNKNOWN_DISTRICT_LABEL`, `PRE_EXISTENCE` (district formed after the crop year started),
   `STRADDLES_ERA`, `DISTRICT_NOT_IN_ERA`.
5. **No reallocation across versions.**
   - Parent-district production is never assigned to child districts.
   - Children are never summed back into parents.
   - **No verified area/production crosswalk exists in the repo.** All 2022-era predecessor links
     are `PENDING`. The 13 new 2022 districts have no predecessor links at all, and several of them
     (Annamayya, Tirupati, Bapatla, Palnadu, Eluru, ...) were carved from more than one parent.
     Only two links are `DOCUMENTED`, both from G.O.Ms.No.524: Markapuram@2025 <- Prakasam@2022
     and Prakasam@2025 <- Prakasam@2022. The Alluri Sitharama Raju and Polavaram links are
     `REPORTED`. None of these links carries area/production shares.
6. **Crops** use the existing `AliasTable` format, with table `IN-AP-DES-WEB-CROPS` and
   `source_id: des_apy_web`.
   - A crop is `MAPPED` only on an exact, unambiguous catalog name match.
   - The following never auto-map:
     - **basis hazards**: Rice, Cotton(lint), Coconut, Groundnut, Mesta, Arecanut, Cashewnut;
     - **non-tonne production units**: Nuts, Bales;
     - **aggregates/residuals**: Oilseeds total, other oilseeds, Other Kharif/Rabi pulses,
       Small millets. These would double count.
   - An empty cell is missing, never zero.
   - Rows mixing Whole Year with seasonal rows are quarantined. None occurred in this report.

## 2a. Cross-check against the data.gov.in channel (live pull 2026-12-10)

The DES web report for 2013-14 and 2014-15 was compared with the data.gov.in (OGD) rows of the same
agency. The OGD `crop_year` is the START year of the agricultural year (start-year alignment gives
1340 matches; end-year alignment gives 2).
- 1340 keys match exactly on area and production.
- 17 keys differ: 12 in production only (mostly coconut, whose unit is nuts and which is never
  auto-mapped), 1 in area only, 4 in both (turmeric, small millets). The web figures look revised.
- 105 keys exist only in OGD and 73 only in the web report. The examples are the same crop under a
  different season label (for example Whole Year in one channel and Kharif in the other). The two
  channels must never be mixed into one seasonal baseline without a reviewed season mapping.
- There is NO independent cross-check from 2015-16 onwards: OGD stops at 2014 and Dataful was not
  used (licence unknown).
- The manifest is `ENABLED` like the other rights-UNKNOWN manifests here: that only permits the pull
  into git-ignored artifacts; nothing is loaded into the DB until the licence decision below.

## 3. Mapping candidate and quarantine counts (real report, 2026-12-10)

**Region table**: `artifacts/des_apy_web/mapping/region_candidates.pending.yaml`, rows sha256
**`2ab1071a3d3d05c850e3916bd86ac41dc931291a19afe7e0233d2cdc15297790`**. This is the sha256 of the
canonically sorted rows. An approval must bind to this hash. The hash is reproducible from the
raw sha256 above plus `AdminHistory` at this commit. Any edit to `AdminHistory` or to the script
changes it. No loader enforces it yet. Every resolved row carries the LGD code of that exact
district version from `AdminHistory` (all 104 resolved rows are LGD LISTED); the 2025-era districts
have no LGD codes yet.

| District-year pairs | Count |
|---|---|
| Total | 118 (13 old labels x 8 years + 12 new x 1 + Annamayya x 2) |
| Resolved to `@2014` (2015-16..2020-21) | 78 |
| Resolved to `@2022` (2022-23, all 26 districts) | 26 |
| `STRADDLES_ERA` (all 13 old labels, 2021-22) | 13 |
| `PRE_EXISTENCE` (Annamayya 2021-22, 1 filled production cell) | 1 |
| `UNKNOWN_DISTRICT_LABEL` | 0 |

**Assumption, to be confirmed by the owner:** the old labels in 2022-23 describe the new,
smaller post-reorganisation territories. The 13 old-label `@2022` resolutions rest on this. The evidence is
supportive but not proof:
- the 13 new districts are reported in the same year;
- total reported crop area (all crops except totals) is lower in 2022-23 than in 2020-21 for
  13 of the 13 old labels. This was checked in a scratch run; no values are stored.

**Crop table**: `crop_aliases.pending.yaml`, entries sha256
`744b22d07ad3bafcc467f03fd5235ea0370a89cd60ac1dab11a8817bbbd8b14d`.

- The report has 45 crops.
- 9 are `MAPPED` candidates: Banana, Castor seed, Dry chillies, Maize, Onion, Potato, Soyabean,
  Sweet potato, Turmeric.
- 12 are blocked (never auto-map).
- 24 are REVIEW (no exact catalog name, e.g. Arhar/Tur, Urad, Moong(Green Gram), Jowar).

**Production cells** (district-year x crop x season), 9,794 in total:

| Outcome | Count |
|---|---|
| Empty (missing, not zero) | 4,902 |
| Region `STRADDLES_ERA` | 549 |
| Region `PRE_EXISTENCE` | 1 |
| `NEVER_AUTO_MAP_BASIS` | 768 |
| `NEVER_AUTO_MAP_AGGREGATE` | 360 |
| Candidate (still subject to crop REVIEW) | 3,214 |

## 4. Evidence readiness for oversupply

**Production alone does not establish oversupply.** F08 (`domain/market/harvest_pressure.py`)
needs all of the following:

- expected production;
- an evidence-backed arrival share;
- a same-season arrival reference backed by at least `MIN_REFERENCE_SEASONS = 3` seasons for the
  same district version;
- crop-calendar harvest fractions;
- reviewed thresholds.

Demand stays unknown either way. A large harvest with strong demand or storage is not oversupply.

The full table is `artifacts/des_apy_web/mapping/readiness.json`, one row per 2022-era and
2025-era district version.

| Era | Versions | DES seasons per version | vs required 3 | Same-id `@2014` seasons (not transferable) | Arrival-quantity history | Price history in era |
|---|---|---|---|---|---|---|
| 2014 (historical) | 13 | 6 from DES web (2015-16..2020-21), plus 2014-15 from OGD | meets 3 | n/a | none | none (2014-2025 backfill NOT_FETCHED; its CSV is header-only) |
| 2022 | 26 | **1** (2022-23) | **short by 2** | 6 for the 13 continuing ids, 0 for the 13 new ones | none | Registry markets first seen 2025-12-06..08, in 13 versions. That is at most ~25 days before the era ended, so it does not overlap 2022-23. |
| 2025 (current, 28) | 28 | **0** | **short by 3** | 6 or 0 | none | Registry (`markets/IN-AP.yaml`) from 2025-12-06 onward. Price only. |

On arrivals:

- No source in the repo maps `arrival_quantity`. The OGD daily price CSVs carry only
  `Arrival_Date` and prices.
- `fm.market_arrivals_as_of` therefore holds no REPORTED arrival quantities to build a reference
  from.
- No district version has production seasons and arrival history in the same era.

### Season arithmetic (headline)

**The current era has 0 DES seasons, and the 26-district 2022 era has only 1 (2022-23), against
the 3 required. F08 therefore stays `INSUFFICIENT_EVIDENCE` for every current district.**

- UPAg 2023-24 and 2024-25 would give the 2022-era versions exactly 3 seasons.
- 2025-26 straddles the 2025-12-31 change and is quarantined. The first clean 2025-era crop year
  is 2026-27 (in progress now).
- 2022-era seasons could count for a 2025-era version only through an owner-approved,
  per-district "territory unchanged 2022 to 2025" crosswalk. No such crosswalk exists.
  Prakasam (Markapuram), Alluri Sitharama Raju (Polavaram) and the 2025 mandal moves
  (e.g. Punganur) change territory, so those districts can never qualify.
- `@2014` seasons never count for 2022 or 2025 versions.

## 5. Backtest and threshold plan (not started; needs data)

1. **Seasonal baselines** per `(district version, crop, season)`.
   - The baseline is the median of production, and of REPORTED arrivals, over at least 3 clean
     seasons in the same version.
   - Persistence (last season) is typed as an estimate, never as an observation.
2. **Leave-one-season-out backtest** once at least 4 seasons exist for a version.
   - Each held-out season's pressure class is computed from the other seasons only. Only data
     available at that time is used (no revised figures from after the season).
   - Report hit rate against observed modal-price drops and arrival surges, with calibration by
     class.
3. **Thresholds.** The ratio bands (normal / elevated / high) are fixed from the backtest and then
   reviewed by the owner.
   - Each band needs a minimum count of supporting seasons and a confidence label that falls as
     seasons shrink or provisional figures dominate.
   - Before review, the classifier returns `INSUFFICIENT_EVIDENCE` (as today).
4. **Insufficient-evidence handling.** Any of these returns `INSUFFICIENT_EVIDENCE` with the
   reason codes, never a guess:
   - fewer than 3 seasons, a missing arrival share, or any unreported market-day in a reference
     season;
   - a straddling or pre-existence year, a blocked crop, a missing licence, or an unapproved
     mapping hash.

## 6. Open gaps

- No arrival-quantity source (see section 4).
- No crop-calendar harvest fractions.
- No crosswalk between district versions.
- DES web has no revision marker.
- The 2022 and 2025 gazette mandal lists are not on file, so the predecessor links stay PENDING.
- LGD has not added the 2025 districts.

## 7. Decisions needed from owner

1. **Licence go/no-go for the DES web report.** The footer says "All rights reserved" and no open
   licence is stated. Until this is decided, no DES web figure is stored in the DB or redistributed.
2. **UPAg account.** Create the login and provide credentials via `.env` only. This is the only
   route to 2023-24+ district APY and to estimates with a revision status.
3. **Region mapping approval by hash.** Review `region_candidates.pending.yaml` (rows sha256
   `2ab1071a...7790`). Approval binds to that exact hash, and any edit voids it.
4. **Crop alias approval by hash** (`IN-AP-DES-WEB-CROPS`, entries sha256 `744b22d0...b14d`),
   including the decision on the 24 REVIEW names and 12 blocked crops.
5. **Whether to commission a 2022-to-2025 "territory unchanged" crosswalk** from gazette or LGD
   mandal lists. Without it, current-era F08 waits for three clean 2025-era seasons (2026-27..2028-29), so 2029 or later, given the publication lag.
6. Confirm that DES 2022-23 rows under the old 13 names are post-reorganisation territory
   (see section 3).
7. Confirm Dataful stays cross-check only, and ICRISAT is excluded.
