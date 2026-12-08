# IN-AP Market Coordinate Resolution Update — Owner Review Report

> Generated after fixing the Wikidata `P131` district normalization (`district_key`) and DoP `MDG` office suffix regex, and adding OpenStreetMap settlement/marketplace nodes (`ODbL 1.0`) from Geofabrik's regional extract (`southern-zone-latest-free.shp.zip`) polygon-tagged against current 28 Andhra Pradesh district boundaries (`2025-12-31` reorganization era).

## 1. Summary Before vs. After (220 IN-AP Markets Total)

| Status / Check | Before | After | Change |
| :--- | :---: | :---: | :---: |
| **`VERIFIED` + `PASS` (Boundary Checked)** | `146` | **`189`** | **`+43`** |
| `UNVERIFIED` (`HELD`) | `49` | `15` | `-34` |
| `CONFLICT` (`HELD`) | `17` | `12` | `-5` |
| `NO_CLAIM` | `8` | `4` | `-4` |
| District Polygon `QUARANTINE` | `0` | `0` | `0` |
| Existing Verified Coordinates Modified | — | **`0`** | Preserved verbatim (`146/146`) |

> **Coordinate Proxy Distinction:** All `189` verified markets represent **town/settlement or post-office proxies (`represents: MARKET_TOWN`, precision `5000 m`)**, never fabricated APMC yard pinpoints. Only explicit `amenity=marketplace` nodes (`MARKET_EXACT`, precision `500 m`) represent yard-level geometry when matched without conflict.

## 2. Root Causes Fixed

1. **`Sri Potti Sri Ramulu Nellore` & `YSR Kadapa` Matching Bug (`src/farmmargin/domain/place_names.py`):**
   - Wikidata spells the district label `"Sri Potti Sri Ramulu Nellore district"` (with a space between `Sri` and `Ramulu`) and `"YSR  Kadapa district"` (double space). Previously `district_key()` only stripped `"Sri Potti Sriramulu"` and omitted `"YSR"`, causing SPSR Nellore and Kadapa candidates to fail district narrowing.
   - `harvest_wikidata_places.py` was also upgraded to traverse up to 4 `P131` hops (`?a1..a4`) and include cities/towns/municipalities (`wd:Q515`, `wd:Q3957`, `wd:Q1549591`).
2. **DoP `MDG` Office Regex (`scripts/build_market_coordinates.py`):**
   - Stripped optional `MDG` (`Mukhya Dak Ghar`, e.g., `Allagadda MDG S.O`) before `[HSB].O`.
3. **OpenStreetMap 3rd Independent Cross-Check (`ODbL 1.0`, `scripts/harvest_osm_places.py`):**
   - Extracted `44,684` OSM settlement/marketplace nodes from Geofabrik's `southern-zone-latest-free.shp.zip` (`gis_osm_places_free_1` + `gis_osm_pois_free_1`) via bounded HTTP `Range` reads.
   - Tagged each node strictly against our 28 current OSM AP district polygons (`artifacts/admin/osm_full/*.json`), rejecting `20,670` outside-state nodes (`Telangana`/`Karnataka`/`Tamil Nadu`/`Odisha`).
   - Added conservative out-of-district outlier pruning when 2+ district-valid sources agree within tolerance and the 3rd outlier sits `OUTSIDE` / `OUTSIDE_STATE` (`9` boundary outliers + `2` wrong-district DoP branch-office collisions dropped).

## 3. SPSR Nellore District Outcome (`6 / 8 VERIFIED + PASS`)

| Market ID | Status | Boundary Decision | Evidence / Action Needed |
| :--- | :---: | :---: | :--- |
| `IN-AP.mkt.nellore-apmc` | `VERIFIED` | `PASS` | DoP + Wikidata (`Nellore`) agree inside `IN-AP.sri-potti-sriramulu-nellore` |
| `IN-AP.mkt.kavali-apmc` | `VERIFIED` | `PASS` | DoP + Wikidata (`Kavali`) agree inside district |
| `IN-AP.mkt.kovur-apmc` | `VERIFIED` | `PASS` | DoP + Wikidata (`Kovur`) agree inside district |
| `IN-AP.mkt.rapur-apmc` | `VERIFIED` | `PASS` | DoP + Wikidata (`Rapur`) agree inside district |
| `IN-AP.mkt.gudur-apmc` | `VERIFIED` | `PASS` | Reclassified accurately under SPSR Nellore / Tirupati era checks (`PASS`) |
| `IN-AP.mkt.sarvepalli-apmc` | `VERIFIED` | `PASS` | DoP + OSM agree (`139 m`, both `INSIDE` SPSR Nellore); outlier Wikidata (`OUTSIDE_STATE`) pruned |
| `IN-AP.mkt.atmakur-spsr-nellore-district-apmc` | `UNVERIFIED` | `HELD` | Single source (`Wikidata` district-narrowed only); flagged for owner review |
| `IN-AP.mkt.udayagiri-apmc` | `CONFLICT` | `HELD` | OSM + Wikidata agree (`140 m`, `INSIDE`); DoP post office is `28.7 km` away (same district) — flagged for manual review |

## 4. Remaining `31` Non-Verified Markets Flagged for Owner Review

- **NO_CLAIM (`4`):** `b-n-kandriga-apmc`, `koilkunta-apmc` (spelling `Koilkuntla`), `v-kota-sub-yard-of-amc-palamaneru` (`Venkatagirikota`), `vijayanagaram-apmc` (`Vizianagaram` transliteration `z`/`j` review needed).
- **UNVERIFIED (`15` — single independent source only):** `araku-valley-apmc`, `atmakur-spsr-nellore-district-apmc`, `chintalapudi-apmc`, `gopalapuram-apmc`, `jaggampet-apmc`, `kalyandurg-apmc`, `kothavalasa-apmc`, `madanapalli-apmc`, `mulakalacheruvu-apmc`, `nandigama-apmc`, `narsapuram-apmc`, `palasa-apmc`, `puttur-apmc`, `samalkot-apmc`, `valmikipuram-apmc`.
- **CONFLICT (`12` — intra-district/outlier disagreement kept `HELD` for human review):** `allagadda-apmc`, `atmakur-nandyal-district-apmc`, `kandukur-apmc`, `kodumur-apmc`, `maddipadu-apmc`, `nagaram-apmc`, `naidupet-apmc`, `narsipatnam-apmc`, `polavaram-apmc`, `ravulapalem-kothapeta-apmc`, `udayagiri-apmc`, `yellamanchili-apmc`.

> **ODbL 1.0 Notice:** Settlement cross-check derived from OpenStreetMap data via Geofabrik regional extract, `(c) OpenStreetMap contributors`, ODbL 1.0 (`https://www.openstreetmap.org/copyright`).
