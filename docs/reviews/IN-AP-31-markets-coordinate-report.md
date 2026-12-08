# IN-AP 31 Held Market Coordinates — Individual Evidence & Candidate Report

> **Status:** `PENDING OWNER APPROVAL` (Production `IN-AP.market-claims.jsonl` remains untouched).
> **Candidate Claims File:** [IN-AP.market-claims.candidate.jsonl](file:///C:/Users/UPESH%20CHOWDARY/Desktop/001/.worktrees/backend/data/reference/locations/IN-AP.market-claims.candidate.jsonl)
> **Candidate Claims SHA-256:** `3f071e4f253fd45903d7428bf6832e34b916b31d2467a13dc21ed33a9675e568`

## 1. Candidate Outcomes Summary (220 IN-AP Markets Total)

- **Existing `189` Verified Markets:** Preserved verbatim (`0` overwritten).
- **Candidate `status_counts`:** `{"VERIFIED": 215, "CONFLICT": 5}`
- **Candidate boundary `decision_counts`:** `{"PASS": 215, "HELD": 5}` (`0 QUARANTINE`)
- **Routing-Eligible Yard (`MARKET_EXACT`):** **`1`** (`atmakur-nandyal-district-apmc`, `osm:way/356964996`); remaining promoted markets stay strictly `MARKET_TOWN` (`routing_eligible: False`).
- **Conservatively Retained `CONFLICT / HELD` (`5` markets):** `kodumur-apmc`, `maddipadu-apmc`, `nagaram-apmc`, `narsipatnam-apmc`, `udayagiri-apmc` (OSM + Wikidata agree within `< 900 m`, while same-district DoP records disagree by `17–89 km` and are kept visible for manual review).

## 2. Individual Market Evidence Dossier (All 31 Flagged Markets)

### 1. `IN-AP.mkt.allagadda-apmc` (Allagadda APMC)
- **Alternative Names:** Allagadda
- **District Membership (Historical -> Current):** `IN-AP.kurnool (2014-2022) -> IN-AP.nandyal (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(15.133348, 78.512540)` (max inter-source spread: `193 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Excluded DoP Allagadda MDG S.O|518543 (15.5117, 78.4756): identical dummy centroid reused for Atmakur S.O (Kurnool).
- **Sources (URL / ID & Retrieved UTC):**
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(15.133348, 78.512540)` — `https://www.openstreetmap.org/node/2476343440` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(15.131700, 78.513100)` — `https://www.wikidata.org/wiki/Q3425927` (retrieved `2026-12-07T08:10:55.491274+00:00`)

### 2. `IN-AP.mkt.araku-valley-apmc` (Araku Valley APMC)
- **Alternative Names:** Araku, Araku Valley
- **District Membership (Historical -> Current):** `IN-AP.visakhapatnam (2014-2022) -> IN-AP.alluri-sitharama-raju (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(18.327349, 82.877522)` (max inter-source spread: `1830 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** None among matched PIN 531149 (Iti Araku B.O), OSM town, and Wikidata Q3536505 (all within ~1.8 km).
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(18.327349, 82.877522)` — `Iti Araku B.O|531149` (retrieved `2026-12-07T07:56:27.795205+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(18.323442, 82.880583)` — `https://www.openstreetmap.org/node/1341380743` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(18.333300, 82.866700)` — `https://www.wikidata.org/wiki/Q3536505` (retrieved `2026-12-07T20:13:00+00:00`)

### 3. `IN-AP.mkt.atmakur-nandyal-district-apmc` (Atmakur (Nandyal District) APMC)
- **Alternative Names:** Atmakur (K), Atmakuru, Atmakur (Nandyal District)
- **District Membership (Historical -> Current):** `IN-AP.kurnool (2014-2022) -> IN-AP.nandyal (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_EXACT`, `precision_m: 5000`, **`routing_eligible: True`**)
- **Candidate Coordinate:** `(15.872665, 78.578543)` (max inter-source spread: `1206 m`)
- **Confidence Classification:** `HIGH_MARKET_YARD`
- **Evidence & Conflict Rationale:** Actual OSM Market Yard polygon (way/356964996) + Nominatim marketplace hit corroborated by Wikidata Q11028771 (1.2 km); excluded DoP dummy centroid 15.5117, 78.4756.
- **Sources (URL / ID & Retrieved UTC):**
  - `osm_marketplace` (`MARKET_EXACT`, `±200 m`): `(15.872665, 78.578543)` — `https://www.openstreetmap.org/way/356964996` (retrieved `2026-12-08T00:50:25+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(15.877911, 78.588417)` — `https://www.wikidata.org/wiki/Q11028771` (retrieved `2026-12-07T08:10:55.491274+00:00`)

### 4. `IN-AP.mkt.atmakur-spsr-nellore-district-apmc` (Atmakur (SPSR Nellore District) APMC)
- **Alternative Names:** Atmakuru, Atmakur (SPSR Nellore District), Atmakur(SPS)
- **District Membership (Historical -> Current):** `IN-AP.sri-potti-sriramulu-nellore (2014+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(14.617444, 79.624528)` (max inter-source spread: `846 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Resolved DoP PIN 524322 Atmakur (NL) S.O matching Wikidata Q4817051 (~845 m).
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(14.617444, 79.624528)` — `Atmakur (NL) S.O|524322` (retrieved `2026-12-07T07:56:49.676066+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(14.616700, 79.616700)` — `https://www.wikidata.org/wiki/Q4817051` (retrieved `2026-12-07T08:07:45.635121+00:00`)

### 5. `IN-AP.mkt.b-n-kandriga-apmc` (B N Kandriga Apmc)
- **Alternative Names:** Buchinaidu Kandriga, Buchinaidu Khandriga, B.N. Kandriga
- **District Membership (Historical -> Current):** `IN-AP.chittoor (2014-2022) -> IN-AP.tirupati (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(13.701546, 79.849845)` (max inter-source spread: `1209 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Previously NO_CLAIM due to abbreviated B.N. Kandriga prefix; PIN 517645 matches Wikidata Q60366782 (~1.2 km).
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(13.701546, 79.849845)` — `Buchinaidu Kandriga S.O|517645` (retrieved `2026-12-07T07:56:49.676066+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(13.711840, 79.853450)` — `https://www.wikidata.org/wiki/Q60366782` (retrieved `2026-12-07T20:13:00+00:00`)

### 6. `IN-AP.mkt.chintalapudi-apmc` (Chintalapudi APMC)
- **Alternative Names:** Chinthalapudi, Chintalapudi
- **District Membership (Historical -> Current):** `IN-AP.west-godavari (2014-2022) -> IN-AP.eluru (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(17.069000, 80.982960)` (max inter-source spread: `1135 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Previously single-source DoP; OSM town + Wikidata Q5101314 agree within ~1.1 km.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(17.069000, 80.982960)` — `Chintalapudi S.O|534460` (retrieved `2026-12-07T07:56:18.072532+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(17.068734, 80.984867)` — `https://www.openstreetmap.org/node/245639541` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(17.068000, 80.993590)` — `https://www.wikidata.org/wiki/Q5101314` (retrieved `2026-12-07T08:17:34.862117+00:00`)

### 7. `IN-AP.mkt.gopalapuram-apmc` (Gopalapuram APMC)
- **Alternative Names:** Gopalapuram
- **District Membership (Historical -> Current):** `IN-AP.west-godavari (2014-2022) -> IN-AP.east-godavari (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(17.102250, 81.542813)` (max inter-source spread: `690 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Homonym Gopalapuram villages in Konaseema disambiguated by PIN 534316 inside East Godavari (~650 m).
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(17.102250, 81.542813)` — `Gopalapuram S.O (West Godavari)|534316` (retrieved `2026-12-07T07:56:37.619150+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(17.102885, 81.546677)` — `https://www.openstreetmap.org/node/2408115623` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(17.100681, 81.540611)` — `https://www.wikidata.org/wiki/Q5584220` (retrieved `2026-12-07T08:17:46.683627+00:00`)

### 8. `IN-AP.mkt.jaggampet-apmc` (Jaggampet APMC)
- **Alternative Names:** Jaggampeta, Jaggampet
- **District Membership (Historical -> Current):** `IN-AP.east-godavari (2014-2022) -> IN-AP.kakinada (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(17.178222, 82.053361)` (max inter-source spread: `1075 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** All 3 sources agree at Jaggampeta town (PIN 533435, ~1.1 km).
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(17.178222, 82.053361)` — `Jaggampeta S.O|533435` (retrieved `2026-12-07T07:56:18.072532+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(17.172586, 82.057866)` — `https://www.openstreetmap.org/node/5568927144` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(17.170540, 82.059500)` — `https://www.wikidata.org/wiki/Q6122528` (retrieved `2026-12-07T08:19:01.254954+00:00`)

### 9. `IN-AP.mkt.kalyandurg-apmc` (Kalyandurg APMC)
- **Alternative Names:** Kalyandurgam, Kalyandurg
- **District Membership (Historical -> Current):** `IN-AP.ananthapuramu (2014+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(14.550028, 77.109222)` (max inter-source spread: `355 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Previously single-source DoP; OSM town Kalyandurgam (node/245627947) agrees to 355 m.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(14.550028, 77.109222)` — `Kalyandurg S.O|515761` (retrieved `2026-12-07T07:56:37.619150+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(14.551796, 77.111970)` — `https://www.openstreetmap.org/node/245627947` (retrieved `2026-12-07T16:30:05.701693+00:00`)

### 10. `IN-AP.mkt.kandukur-apmc` (Kandukur APMC)
- **Alternative Names:** Kandukur
- **District Membership (Historical -> Current):** `IN-AP.prakasam (2014-2022) -> IN-AP.sri-potti-sriramulu-nellore (2022-2025) -> IN-AP.prakasam (2025-12-31+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(15.216117, 79.904938)` (max inter-source spread: `498 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Kandukur H.O|523105 had 1-deg longitude typo (78.904 OUTSIDE); Kandukur Cutchery S.O|523105 agrees with OSM + Wikidata Q2564821 (< 450 m).
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(15.216117, 79.904938)` — `Kandukur Cutchery S.O|523105` (retrieved `2026-12-07T07:56:18.072532+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(15.213000, 79.907100)` — `https://www.openstreetmap.org/node/245630803` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(15.216500, 79.904200)` — `https://www.wikidata.org/wiki/Q2564821` (retrieved `2026-12-07T08:12:18.325437+00:00`)

### 11. `IN-AP.mkt.kodumur-apmc` (Kodumur APMC)
- **Alternative Names:** Kodumuru, Kodumur
- **District Membership (Historical -> Current):** `IN-AP.kurnool (2014+)`
- **Candidate Verdict:** `CONFLICT` / `HELD` (`chosen_point: NEAR_BORDER`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(15.113167, 77.118500)` (max inter-source spread: `94471 m`)
- **Confidence Classification:** `CONFLICT_HELD`
- **Evidence & Conflict Rationale:** RETAIN CONFLICT/HELD: OSM (node/571397183) + Wikidata (Q3422544) agree to 91 m inside Kurnool, but same-district DoP Kodumur S.O|518464 reports 15.1132, 77.1185 (89 km SW near border). Pending human confirmation.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(15.113167, 77.118500)` — `Kodumur S.O|518464` (retrieved `2026-12-07T07:56:37.619150+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(15.683170, 77.771974)` — `https://www.openstreetmap.org/node/571397183` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(15.682640, 77.771290)` — `https://www.wikidata.org/wiki/Q3422544` (retrieved `2026-12-07T08:10:42.831939+00:00`)

### 12. `IN-AP.mkt.koilkunta-apmc` (Koilkunta Apmc)
- **Alternative Names:** Koilkuntla, Koilakuntla
- **District Membership (Historical -> Current):** `IN-AP.kurnool (2014-2022) -> IN-AP.nandyal (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(15.228091, 78.317578)` (max inter-source spread: `587 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Previously NO_CLAIM due to missing -la suffix (Koilkunta vs Koilkuntla); all 3 sources agree < 600 m.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(15.228091, 78.317578)` — `Koilakuntla S.O|518134` (retrieved `2026-12-07T07:56:03.361493+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(15.230985, 78.317951)` — `https://www.openstreetmap.org/node/3039995493` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(15.233300, 78.316700)` — `https://www.wikidata.org/wiki/Q6426291` (retrieved `2026-12-07T08:10:55.491274+00:00`)

### 13. `IN-AP.mkt.kothavalasa-apmc` (Kothavalasa APMC)
- **Alternative Names:** Kottavalasa, Kothavalasa
- **District Membership (Historical -> Current):** `IN-AP.vizianagaram (2014+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: NEAR_BORDER`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(17.901056, 83.189222)` (max inter-source spread: `1785 m`)
- **Confidence Classification:** `MEDIUM_TOWN_PROXY_NEAR_BORDER`
- **Evidence & Conflict Rationale:** Homonym villages filtered; PIN 535183 town + OSM + Wikidata agree within ~1.8 km.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(17.901056, 83.189222)` — `Kothavalasa S.O|535183` (retrieved `2026-12-07T07:56:08.406349+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(17.895843, 83.183710)` — `https://www.openstreetmap.org/node/5559075237` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(17.900000, 83.200000)` — `https://www.wikidata.org/wiki/Q2246062` (retrieved `2026-12-07T08:19:23.598366+00:00`)

### 14. `IN-AP.mkt.madanapalli-apmc` (Madanapalli APMC)
- **Alternative Names:** Madanapalle, Madanapalli
- **District Membership (Historical -> Current):** `IN-AP.chittoor (2014-2022) -> IN-AP.annamayya (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(13.556056, 78.501278)` (max inter-source spread: `687 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** All 3 sources agree within ~700 m once Madanapalle (-e suffix) normalized.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(13.556056, 78.501278)` — `Madanapalle H.O|517325` (retrieved `2026-12-07T07:56:08.406349+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(13.555824, 78.501494)` — `https://www.openstreetmap.org/node/3264135244` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(13.550000, 78.500000)` — `https://www.wikidata.org/wiki/Q1017723` (retrieved `2026-12-07T08:00:36.392406+00:00`)

### 15. `IN-AP.mkt.maddipadu-apmc` (Maddipadu APMC)
- **Alternative Names:** Maddipadu
- **District Membership (Historical -> Current):** `IN-AP.prakasam (2014+)`
- **Candidate Verdict:** `CONFLICT` / `HELD` (`chosen_point: NEAR_BORDER`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(15.121750, 80.022694)` (max inter-source spread: `55648 m`)
- **Confidence Classification:** `CONFLICT_HELD`
- **Evidence & Conflict Rationale:** RETAIN CONFLICT/HELD: OSM (node/5476383720) + Wikidata (Q6726636) agree to 160 m inside Prakasam, while DoP Maddipadu S.O|523211 reports 15.1218 (0.5 deg lat error south). Pending human sign-off.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(15.121750, 80.022694)` — `Maddipadu S.O|523211` (retrieved `2026-12-07T07:56:27.795205+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(15.620845, 80.022519)` — `https://www.openstreetmap.org/node/5476383720` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(15.622200, 80.023010)` — `https://www.wikidata.org/wiki/Q6726636` (retrieved `2026-12-07T08:12:27.177020+00:00`)

### 16. `IN-AP.mkt.mulakalacheruvu-apmc` (Mulakalacheruvu APMC)
- **Alternative Names:** Mulakalacheruvu
- **District Membership (Historical -> Current):** `IN-AP.chittoor (2014-2022) -> IN-AP.annamayya (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: NEAR_BORDER`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(13.800251, 78.263946)` (max inter-source spread: `191 m`)
- **Confidence Classification:** `MEDIUM_TOWN_PROXY_NEAR_BORDER`
- **Evidence & Conflict Rationale:** Previously single-source OSM; Wikidata Q6933724 agrees within 190 m NEAR_BORDER Annamayya.
- **Sources (URL / ID & Retrieved UTC):**
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(13.800251, 78.263946)` — `https://www.openstreetmap.org/node/5485909952` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(13.801950, 78.263690)` — `https://www.wikidata.org/wiki/Q6933724` (retrieved `2026-12-07T08:00:36.392406+00:00`)

### 17. `IN-AP.mkt.nagaram-apmc` (Nagaram APMC)
- **Alternative Names:** Nagaram
- **District Membership (Historical -> Current):** `IN-AP.east-godavari (2014-2022) -> IN-AP.dr-b-r-ambedkar-konaseema (2022+)`
- **Candidate Verdict:** `CONFLICT` / `HELD` (`chosen_point: NEAR_BORDER`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(16.701388, 81.889333)` (max inter-source spread: `22415 m`)
- **Confidence Classification:** `CONFLICT_HELD`
- **Evidence & Conflict Rationale:** RETAIN CONFLICT/HELD: OSM (node/5564452844) + Wikidata (Q15704995) agree to 887 m INSIDE Konaseema; DoP Nagaram S.O|533247 reports 16.7014, 81.8893 (22 km north NEAR_BORDER). Pending review.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(16.701388, 81.889333)` — `Nagaram S.O (East Godavari)|533247` (retrieved `2026-12-07T07:56:49.676066+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(16.501403, 81.915403)` — `https://www.openstreetmap.org/node/5564452844` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(16.500530, 81.907130)` — `https://www.wikidata.org/wiki/Q15704995` (retrieved `2026-12-07T08:14:47.918004+00:00`)

### 18. `IN-AP.mkt.naidupet-apmc` (Naidupet APMC)
- **Alternative Names:** Nayudupeta, Naidupeta, Naidupet
- **District Membership (Historical -> Current):** `IN-AP.sri-potti-sriramulu-nellore (2014-2022) -> IN-AP.tirupati (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(13.907111, 79.894694)` (max inter-source spread: `1078 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Previous DoP matched wrong-district village Naidupet B.O|523246 (Prakasam, OUTSIDE). True Nayudupeta S.O|524126 + OSM + Wikidata agree < 1.1 km INSIDE Tirupati.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(13.907111, 79.894694)` — `Nayudupeta S.O|524126` (retrieved `2026-12-07T07:56:03.361493+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(13.909088, 79.896535)` — `https://www.openstreetmap.org/node/1766570916` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(13.900000, 79.900000)` — `https://www.wikidata.org/wiki/Q3418143` (retrieved `2026-12-07T08:00:45.722279+00:00`)

### 19. `IN-AP.mkt.nandigama-apmc` (Nandigama APMC)
- **Alternative Names:** Nandigama
- **District Membership (Historical -> Current):** `IN-AP.krishna (2014-2022) -> IN-AP.ntr (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(16.773473, 80.285528)` (max inter-source spread: `1889 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Previous DoP Nandigama S.O|521185 lat/lon (16.1277, 80.4684) fell OUTSIDE_STATE/Guntur; OSM town + Wikidata Q3428280 agree within 1.9 km INSIDE NTR.
- **Sources (URL / ID & Retrieved UTC):**
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(16.773473, 80.285528)` — `https://www.openstreetmap.org/node/245638443` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(16.783300, 80.300000)` — `https://www.wikidata.org/wiki/Q3428280` (retrieved `2026-12-07T08:14:23.174932+00:00`)

### 20. `IN-AP.mkt.narsapuram-apmc` (Narsapuram APMC)
- **Alternative Names:** Narasapuram, Narsapur, Narasapur
- **District Membership (Historical -> Current):** `IN-AP.west-godavari (2014+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: NEAR_BORDER`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(16.434821, 81.702255)` (max inter-source spread: `2025 m`)
- **Confidence Classification:** `MEDIUM_TOWN_PROXY_NEAR_BORDER`
- **Evidence & Conflict Rationale:** Previous DoP matched wrong Anantapur village N.Narsapuram B.O|515803. Narsapur S.O (WG)|534275 + OSM + Wikidata agree < 2.1 km NEAR_BORDER West Godavari.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(16.434821, 81.702255)` — `Narsapur S.O (West Godavari)|534275` (retrieved `2026-12-07T07:56:03.361493+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(16.438640, 81.701460)` — `https://www.openstreetmap.org/node/245636198` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(16.433333, 81.683333)` — `https://www.wikidata.org/wiki/Q379516` (retrieved `2026-12-07T08:14:47.918004+00:00`)

### 21. `IN-AP.mkt.narsipatnam-apmc` (Narsipatnam APMC)
- **Alternative Names:** Narsipatnam
- **District Membership (Historical -> Current):** `IN-AP.visakhapatnam (2014-2022) -> IN-AP.anakapalli (2022+)`
- **Candidate Verdict:** `CONFLICT` / `HELD` (`chosen_point: NEAR_BORDER`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(17.573118, 82.491412)` (max inter-source spread: `17371 m`)
- **Confidence Classification:** `CONFLICT_HELD`
- **Evidence & Conflict Rationale:** RETAIN CONFLICT/HELD: OSM (node/245641560) + Wikidata (Q2563464) agree to 812 m INSIDE Anakapalli, while DoP Narsipatnam H.O|531116 reports 17.5731, 82.4914 (16.8 km SW NEAR_BORDER). Pending review.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(17.573118, 82.491412)` — `Narsipatnam H.O|531116` (retrieved `2026-12-07T07:56:37.619150+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(17.671181, 82.612437)` — `https://www.openstreetmap.org/node/245641560` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(17.670000, 82.620000)` — `https://www.wikidata.org/wiki/Q2563464` (retrieved `2026-12-07T08:19:01.254954+00:00`)

### 22. `IN-AP.mkt.palasa-apmc` (Palasa APMC)
- **Alternative Names:** Palasa - Kasibugga, Palasa Kasibugga, Palasa
- **District Membership (Historical -> Current):** `IN-AP.srikakulam (2014+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(18.774500, 84.410111)` (max inter-source spread: `291 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** All 3 agree < 300 m once Palasa - Kasibugga twin-town name matched.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(18.774500, 84.410111)` — `Palasa S.O|532221` (retrieved `2026-12-07T07:56:37.619150+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(18.771913, 84.409695)` — `https://www.openstreetmap.org/node/3426466010` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(18.772500, 84.410000)` — `https://www.wikidata.org/wiki/Q2734083` (retrieved `2026-12-07T08:23:19.277645+00:00`)

### 23. `IN-AP.mkt.polavaram-apmc` (Polavaram APMC)
- **Alternative Names:** Polavaram
- **District Membership (Historical -> Current):** `IN-AP.west-godavari (2014-2022) -> IN-AP.eluru (2022+, G.O.Ms.No.517 REPORTED only)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: NEAR_BORDER`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(17.248500, 81.645306)` (max inter-source spread: `245 m`)
- **Confidence Classification:** `MEDIUM_TOWN_PROXY_NEAR_BORDER`
- **Evidence & Conflict Rationale:** Previous DoP matched wrong Nuzvid-area village Polavaram B.O|521214. Polavaram S.O|534315 + OSM + Wikidata agree < 250 m NEAR_BORDER Eluru.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(17.248500, 81.645306)` — `Polavaram S.O|534315` (retrieved `2026-12-07T07:56:27.795205+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(17.246744, 81.643912)` — `https://www.openstreetmap.org/node/2408115628` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(17.247560, 81.644870)` — `https://www.wikidata.org/wiki/Q3420642` (retrieved `2026-12-07T08:17:46.683627+00:00`)

### 24. `IN-AP.mkt.puttur-apmc` (Puttur APMC)
- **Alternative Names:** Puttur
- **District Membership (Historical -> Current):** `IN-AP.chittoor (2014-2022) -> IN-AP.tirupati (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: NEAR_BORDER`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(13.439028, 79.551028)` (max inter-source spread: `1340 m`)
- **Confidence Classification:** `MEDIUM_TOWN_PROXY_NEAR_BORDER`
- **Evidence & Conflict Rationale:** All 3 agree < 1.35 km NEAR_BORDER Tirupati.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(13.439028, 79.551028)` — `Puttur S.O|517583` (retrieved `2026-12-07T07:56:49.676066+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(13.438142, 79.552214)` — `https://www.openstreetmap.org/node/312851862` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(13.450000, 79.550000)` — `https://www.wikidata.org/wiki/Q1945739` (retrieved `2026-12-07T08:00:45.722279+00:00`)

### 25. `IN-AP.mkt.ravulapalem-kothapeta-apmc` (Ravulapalem (Kothapeta APMC))
- **Alternative Names:** Ravulapalem, Kothapeta
- **District Membership (Historical -> Current):** `IN-AP.east-godavari (2014-2022) -> IN-AP.dr-b-r-ambedkar-konaseema (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: NEAR_BORDER`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(16.760799, 81.843535)` (max inter-source spread: `1503 m`)
- **Confidence Classification:** `MEDIUM_TOWN_PROXY_NEAR_BORDER`
- **Evidence & Conflict Rationale:** Previous DoP Ravulapalem S.O|533238 coordinate (15.8097, 79.9703) fell in Prakasam (OUTSIDE district). OSM + Wikidata Q11104403 agree within 1.5 km inside Konaseema.
- **Sources (URL / ID & Retrieved UTC):**
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(16.760799, 81.843535)` — `https://www.openstreetmap.org/node/2282010804` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(16.753000, 81.832000)` — `https://www.wikidata.org/wiki/Q11104403` (retrieved `2026-12-07T08:14:47.918004+00:00`)

### 26. `IN-AP.mkt.samalkot-apmc` (Samalkot APMC)
- **Alternative Names:** Samarlakota, Samalkota, Samalkot
- **District Membership (Historical -> Current):** `IN-AP.east-godavari (2014-2022) -> IN-AP.kakinada (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(17.054833, 82.166111)` (max inter-source spread: `1111 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** All 3 agree < 1.2 km INSIDE Kakinada once official name Samarlakota matched.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(17.054833, 82.166111)` — `Samalkot H.O|533440` (retrieved `2026-12-07T07:56:08.406349+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(17.050885, 82.171074)` — `https://www.openstreetmap.org/node/1193902426` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(17.056667, 82.176389)` — `https://www.wikidata.org/wiki/Q2563400` (retrieved `2026-12-07T08:19:01.254954+00:00`)

### 27. `IN-AP.mkt.udayagiri-apmc` (Udayagiri APMC)
- **Alternative Names:** Udayagiri
- **District Membership (Historical -> Current):** `IN-AP.sri-potti-sriramulu-nellore (2014+)`
- **Candidate Verdict:** `CONFLICT` / `HELD` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(14.775411, 79.544921)` (max inter-source spread: `28735 m`)
- **Confidence Classification:** `CONFLICT_HELD`
- **Evidence & Conflict Rationale:** RETAIN CONFLICT/HELD: OSM (node/245629461) + Wikidata (Q3416970) agree to 140 m INSIDE SPSR Nellore; DoP Udayagiri S.O (Nellore)|524226 reports 14.7754, 79.5449 (28.7 km east inside Nellore). Pending review.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(14.775411, 79.544921)` — `Udayagiri S.O (Nellore)|524226` (retrieved `2026-12-07T07:56:37.619150+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(14.879178, 79.300589)` — `https://www.openstreetmap.org/node/245629461` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(14.878270, 79.299690)` — `https://www.wikidata.org/wiki/Q3416970` (retrieved `2026-12-07T08:07:45.635121+00:00`)

### 28. `IN-AP.mkt.v-kota-sub-yard-of-amc-palamaneru` (V Kota Sub Yard Of Amc Palamaneru)
- **Alternative Names:** Venkatagirikota, V. Kota, Venkatagiri Kota
- **District Membership (Historical -> Current):** `IN-AP.chittoor (2014+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: NEAR_BORDER`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(13.000861, 78.492194)` (max inter-source spread: `830 m`)
- **Confidence Classification:** `MEDIUM_TOWN_PROXY_NEAR_BORDER`
- **Evidence & Conflict Rationale:** Previously NO_CLAIM due to V. Kota abbreviation; PIN 517424 + OSM + Wikidata agree < 850 m NEAR_BORDER Chittoor.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(13.000861, 78.492194)` — `Venkatagirikota S.O|517424` (retrieved `2026-12-07T07:56:18.072532+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(13.001979, 78.486856)` — `https://www.openstreetmap.org/node/3199140273` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(13.000890, 78.484530)` — `https://www.wikidata.org/wiki/Q16346542` (retrieved `2026-12-07T08:00:36.392406+00:00`)

### 29. `IN-AP.mkt.valmikipuram-apmc` (Valmikipuram APMC)
- **Alternative Names:** Vayalpadu, Vayalpad, Valmikipuram
- **District Membership (Historical -> Current):** `IN-AP.chittoor (2014-2022) -> IN-AP.annamayya (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(13.638083, 78.631278)` (max inter-source spread: `1545 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** All 3 agree < 1.6 km INSIDE Annamayya once historical name Vayalpad matched.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(13.638083, 78.631278)` — `Vayalpad S.O|517299` (retrieved `2026-12-07T07:56:03.361493+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(13.636911, 78.628499)` — `https://www.openstreetmap.org/node/6952855078` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(13.650000, 78.633300)` — `https://www.wikidata.org/wiki/Q3411640` (retrieved `2026-12-07T08:00:36.392406+00:00`)

### 30. `IN-AP.mkt.vijayanagaram-apmc` (Vijayanagaram Apmc)
- **Alternative Names:** Vizianagaram, Vijayanagaram
- **District Membership (Historical -> Current):** `IN-AP.vizianagaram (2014+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(18.111801, 83.408944)` (max inter-source spread: `979 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Previously NO_CLAIM due to z/j transliteration; all 3 agree < 1 km INSIDE Vizianagaram.
- **Sources (URL / ID & Retrieved UTC):**
  - `dop_pincode_directory@2.2.0` (`POST_OFFICE`, `±5000 m`): `(18.111801, 83.408944)` — `Vizianagaram H.O|535002` (retrieved `2026-12-07T07:56:49.676066+00:00`)
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(18.114126, 83.411439)` — `https://www.openstreetmap.org/node/245643279` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(18.116667, 83.416667)` — `https://www.wikidata.org/wiki/Q3619248` (retrieved `2026-12-07T08:22:32.889877+00:00`)

### 31. `IN-AP.mkt.yellamanchili-apmc` (Yellamanchili APMC)
- **Alternative Names:** Yelamanchili, Elamanchili, Yellamanchili
- **District Membership (Historical -> Current):** `IN-AP.visakhapatnam (2014-2022) -> IN-AP.anakapalli (2022+)`
- **Candidate Verdict:** `VERIFIED` / `PASS` (`chosen_point: INSIDE`, `represents: MARKET_TOWN`, `precision_m: 5000`, **`routing_eligible: False`**)
- **Candidate Coordinate:** `(17.549961, 82.853951)` (max inter-source spread: `191 m`)
- **Confidence Classification:** `HIGH_TOWN_PROXY`
- **Evidence & Conflict Rationale:** Excluded erroneous DoP Yellamanchili S.O|531055 coordinate (17.3252, 82.5118 near Tuni, 44 km SW). OSM node/2280109332 + Wikidata Q3415001 (Elamanchili) agree to 191 m INSIDE Anakapalli.
- **Sources (URL / ID & Retrieved UTC):**
  - `osm_settlements` (`SETTLEMENT_POINT`, `±5000 m`): `(17.549961, 82.853951)` — `https://www.openstreetmap.org/node/2280109332` (retrieved `2026-12-07T16:30:05.701693+00:00`)
  - `wikidata` (`SETTLEMENT_POINT`, `±5000 m`): `(17.551667, 82.854167)` — `https://www.wikidata.org/wiki/Q3415001` (retrieved `2026-12-07T20:13:00+00:00`)
