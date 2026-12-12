# IN-AP historical alias candidate v3 (`PENDING`; not approved, not active)

**Entries SHA-256 (the project's own `AliasTable.entries_sha256`): `410cb3e6418b3d63b4e733a4f5a193adaff5529b0c45c9df210f23455843829a`**
File: `data/reference/market_aliases/IN-AP.candidate-v3-2014-2025.yaml` (1,295 rows). Regenerate with
`uv run python -m scripts.build_historical_alias_candidate`; audit with
`uv run python -m scripts.audit_historical_mapping --table approved=… --table candidate_v3=…`.
Raw data and per-row evidence stay in git-ignored `artifacts/ogd_history/` (`mapping_audit/audit.json`,
`mapping_audit/v3_evidence.json`). The approved production table `IN-AP.yaml` (hash `55ab917a…93c1`) is
unmodified; a unit test pins it and checks that v3 keeps every approved row. Status: **no approval is
requested for activation of anything yet; see "Approval request" at the end.**

## 0. Correction of an earlier claim
I reported "4,600+ days" downloaded. That was wrong: it counted lines of a restart log (7,407 lines,
4,617 `UNMAPPED` lines), not days. The backfill window is 2015-07-01..2022-06-30 = **2,557 calendar days**
(2,922 is 2015-01-01..2022-12-31, a different window). Every one of the 2,557 days has a stored review;
**2,444 days have rows** and **113 days (2018-03-20..2018-07-10) returned an empty page**. An empty page
is not proof of "no trading": those days are unproven gaps, not zeros. The feed also thins sharply:
rows per year 78k (2015), 156k, 137k, 23k (2018), 23k, 7k, 9k, 10k (2022); markets reporting per year
190 → 189 → 188 → 140 → 59 → 26 → 26 → 35. For F08 this means usable price history after 2018 is sparse.

## 1. What the dry run read
**Lead finding: row coverage is not the gate; the day is.** The ingestion gate rejects a whole day when
more than 20 % of its rows are rejected (`max_rejected_fraction` 0.2). So I ran every stored day through the
production path read-only (`evaluate_batch` with `MarketNormalizer.bind(day, "IN-AP")`: partition, price and
canonical-key checks included; no fetch, no write):

| Table | Days REPORTED | Days UNMAPPED (day rejected, 100 % alias failures) | Days QUARANTINED | Accepted canonical records |
| --- | ---: | ---: | ---: | ---: |
| approved production | 0 | 2,444 | 113 | 0 |
| **candidate v3** | **2,270** | **172** | **115** | **377,438** |

(2,557 days. The 113 QUARANTINED days in the approved row are the empty-page days; v3 adds 2 more days whose rejects
also include a price or duplicate problem.) By year (v3 days REPORTED / UNMAPPED / QUARANTINED): 2015 181/3/0,
2016 366/0/0, 2017 364/1/0, 2018 225/26/114, 2019 319/45/1, 2020 366/0/0, 2021 363/2/0, 2022 86/95/0. Rejection reasons
on v3: `UNMAPPED_ALIAS` 58,362 rows, `INVALID_VALUE` 13 (a price order or value the normalizer refuses),
`CONFLICTING_DUPLICATE` 8. On canonical keys: 4 duplicates folded and 4 conflicts, all Guntur / Duggirala /
Turmeric: **no two different raw labels collapsed onto one canonical key** beyond the raw repeats.
So approving v3 would let 2,270 of 2,557 days through the gate for ingestion into review partitions; it does **not**
by itself unblock the F08 endpoint (section 6).

Row-level view (442,172 stored rows; sha256 of the sorted row stream is in `audit.json`): approved 0 %, v2 0 %,
**v3 383,810 mapped = 86.80 %**, 58,362 unmapped, 0 ambiguous. Why 0 % before: the old feed writes bare market
names ("Ichapuram") where the approved table has "Ichapuram APMC", under the old district. v3 failures: 44,035 rows
at market (25 labels, section 5), 13,992 at crop (63 commodity codes not in the catalog), 335 at one variety label
"(Red Nanital)" (section 2). Repeated raw keys: 9 excess rows, of which 4 keys / 8 rows have different prices
(quarantined, never averaged).

Coverage by year (rows, v3): 2015 85.09 %, 2016 86.68, 2017 88.50, 2018 87.36, 2019 85.21, 2020 92.38, 2021 91.88,
2022 72.08 (rows dated after 2022-04-03 under an old district name stay unmapped for markets whose district
changed). By district (old names as reported): Nellore 99.99, Anantapur 98.03, Visakhapatnam 96.50, Vijayanagaram
94.59, Guntur 94.48, Kurnool 92.79, West Godavari 87.52, Cuddapah 87.36, Srikakulam 86.57, Prakasam 85.62,
East Godavari 80.27, Krishna 80.21, Chittor 65.58. By market: 191 labels; 77 below 100 %, 25 at 0 %. By crop:
119 labels; 63 at 0 % (codes missing from the catalog). Full tables in `audit.json`.

## 2. What v3 adds to v2 (1,295 rows = 744 − 4 restated + 166 + 9 + 248 + 128 + 4)
* **166 market-label rows** (exact label identity, see rules). Evidence tiers: A 54, B 85, C 27. Rompicherla
  (914 rows) is resolved by the approved table's own scope: two markets share the name, one is scoped to Chittoor,
  the raw district is Chittoor.
* **9 crop rows** through the official Agmarknet commodity code (codes are 1:1 with labels in the data):
  | Raw label | Code | Catalog crop | Rows |
  | --- | ---: | --- | ---: |
  | Paddy(Dhan)(Common) | 2 | Paddy(Common) | 135,052 |
  | Black Gram (Urd Beans)(Whole) | 8 | Black Gram(Urd Beans)(Whole) | 22,081 |
  | Arhar (Tur/Red Gram)(Whole) | 49 | Red gram/Arhar/Tur(whole) | 8,645 |
  | Green Gram (Moong)(Whole) | 9 | Green Gram(Moong)(Whole) | 3,487 |
  | Ragi (Finger Millet) | 30 | Ragi(Finger Millet) | 731 |
  | Jack Fruit | 182 | Jack Fruit(Ripe) | 199 |
  | Bengal Gram Dal (Chana Dal) | 263 | Bengal Gram Dal(Chana Dal) | 41 |
  | Arhar Dal(Tur Dal) | 260 | Red gram split/Arhar dal/Tur dal | 8 |
  | Black Gram Dal (Urd Dal) | 264 | Black Gram Dal(Urd Dal) | 3 |
  Owner check: "Jack Fruit" maps to the catalog's "Jack Fruit(Ripe)" only because both carry code 182.
* **248 variety rows and 128 grade rows**, generated mechanically from every label observed, by the approved
  table's own convention (id = slug of the label, scoped to the crop). They are **unreviewed label-identity rows**;
  "0 variety/grade failures" is true by construction and says nothing about quality. Two checks: no two new labels
  share an id, and no new id equals an id already in use under a differently spelled label. That second check caught
  one: "(Red Nanital)" (335 rows) would have been joined silently to the approved "Red Nanital" (`potato.red-nanital`);
  it is left out for your decision. "Medium" and "FAQ" stay two grades.
* **The four Markapuram-era rows restated** (item 1).

## 3. Rules (each checkable in `v3_evidence.json`)
1. Market: the label (a trailing "(AP)" tag dropped) + " APMC" must name exactly one canonical market. No fuzzy or
   transliteration match. The district scope is the one the source reported.
2. Tier A (54): the LGD sub-district cache lists a same-named mandal in the market's current district and that is
   the raw district: nothing moved. Tier B (85): the raw district differs from the current one; the row has a window
   2014-06-02 .. 2022-04-03 (2025-12-30 for the documented Markapuram move, G.O.Ms.No.524), so later rows under the
   old name stay unmapped. Tier C (27): unchanged district, but no same-named LGD mandal to corroborate.
3. **No independent source of a mandal's 2014-era district is on file.** The admin-history file records the
   2014→2022 district links as PENDING/absent, and the LGD `district_census2011_code` belongs to the LGD
   *district*, not to the mandal's 2011 district (I first read it the wrong way and removed that rule). So for tiers B
   and C the historical district rests on what the source reported; the market identity rests on the exact name.
4. Crop through the commodity code only; a code absent from the catalog stays unmapped.

## 4. Review checklist answers
1. **Cumbum, Giddalur, Kanigiri, Markapur.** The 2019-04-01 start was a "conservative review limit" with no
   source. The stored OGD rows show these markets reporting under Prakasam from the first stored day:
   Markapur 2015-07-01..2017-11-28 (2,282 rows), Giddalur ..2018-01-03 (901), Kanigiri ..2018-02-01 (1,772),
   Cumbum(AP) ..2017-12-23 (896). Rows are the only dated evidence on file; the legal establishment dates of the
   market committees are **not** on file and I could not verify them. The window is a label guard, not an
   operating-date claim, so v3 uses the era start 2014-06-02 to the documented 2025-12-30 end for both the
   "X APMC" and the bare labels. Needs owner acceptance.
2. **All 220 canonical markets against boundaries.** 165 are reached by a stored label pair; 55 never appear in the
   2015-22 data (new markets). Against the LGD cache: 161 agree on the current district, 15 differ, 44 have no
   same-named LGD mandal. The 15 are Addanki, Santhamaguluru (registry Prakasam, LGD Bapatla), Cumbum, Giddalur,
   Kanigiri, Podili, Yerragondapalem (Markapuram move, LGD lags), Punganur, Somala (2025 transfers to Annamayya),
   Rajampet, Mandapeta, Nagaram, Kandukur, Gudur, Rompicherla(Palnadu) (name collisions or lag). None blocks a v3
   row; they need the official mandal list by district to settle. Polavaram-era moves are not covered: the file
   records them as REPORTED only.
3. **Vijayawada, Jaggayyapeta, Narasaraopet, Bapatla, Chirala.** The existing resolver does not handle them: the
   admin history has no 2014→2022 predecessor link for NTR, Palnadu or Bapatla. v3 maps them by exact label under the
   reported old district (Krishna, Guntur, Guntur, Prakasam) with the 2022-04-03 window, tier B. Their rows end in
   2017-11 .. 2018-03, so the window loses nothing in the stored data. No new district alias was added.
4. **Dry run**: section 1 (row level and the day-level production gate).
5. **Totals**: raw 442,172; mapped 383,810; unmapped 58,362; ambiguous 0; raw repeats 9 excess rows; conflicting keys 4
   (8 rows); by year/district/market/crop in `audit.json`.
6. **Day count**: section 0.
7. **Commodity/variety/grade**: 119 commodity labels (9 mapped by code, 63 not in the catalog, the rest already in
   the table), 248 variety and 128 grade rows by label identity (unreviewed), none merged, one withheld. Rythu Bazar markets stay separate
   from APMC markets (unresolved).
8. **Temporal leakage and historical district features**: baselines use strictly earlier seasons of the same region
   version; a prior price window still open when the target opens is skipped; production of another region version
   never enters a baseline (tests, two mutations caught). The price side was checked in the script itself:
   `evaluate_f08_backtest.load_prices` takes each price's region from the REPORTED district label resolved through
   `AdminHistory` on the price's own date, never from the registry's current district, so a 2016 Narasaraopet price
   is Guntur@2014, not Palnadu@2022 (new test, `tests/unit/test_f08_backtest_prices.py`). That check found a real
   gap: `AdminHistory` did not know the feed's spellings "Chittor" and "Vijayanagaram", so the backtest would have
   silently dropped about 66,000 rows (15 %) of the stored prices (Chittor 45,350 + Vijayanagaram 21,071). Both
   aliases are now in the generator `scripts/build_admin_history.py` and the generated file (nothing else changed). Limit stated in every report now (`timing`):
   official production figures are published after the harvest, so the backtest shows association, not foresight.
   Backfilled price rows carry an ingestion time as `available_at`, so a live as-of query never sees them early.
9. **Approved table**: unmodified (hash pinned in `tests/unit/test_historical_alias_candidate.py`).
10. **Hash**: at the top.

## 5. Unresolved (left out, not guessed)
* **25 market label pairs, 44,035 rows** (none has an exact canonical name):
  Chittor: Bangarupalem 2,086, Chittor(Rythu Bazar) 1,975, Thottambedu 912, Tirupati 1,989, Vayalapadu 2,154,
  Vepanjari 981; Cuddapah: Koduru 2,034; East Godavari: Allavaram 875, Kakinada 938, Kothapeta 2,611,
  Sampara 1,816, Tellarevu 934; Guntur: Pidugurala(Palnadu) 1,706; Krishna: Malleswaram 2,971, Movva Hqs 2,358,
  Penamaluru 1,108; Kurnool: A.A.Nagar,Kurnool,RBZ 5, Atmakur 3,738, Kurnool(Rythu Bazar) 49; Prakasam: Martur 2,856,
  Ongole(Rythu Bazar) 2,673; Srikakulam: Sompeta 1,887; West Godavari: Eluru(P.Sri.Mkt),RBZ 992, Eluru-II,RBZ 944,
  Gopalavaram 1,867. Atmakur under Kurnool most likely is Atmakur (Nandyal District) APMC, and Tirupati is likely
  Tirupati APMC, but nothing on file settles either; the owner can approve single explicit aliases.
* **63 commodity codes** not in the crop catalog (13,992 rows), led by Bhindi 2,197, Carrot 1,932, Cucumbar 1,389,
  Bitter gourd 1,155, Groundnut pods (raw) 1,002, Groundnut (Split) 994, Copra 921, Beetroot 777, Coriander(Leaves)
  763, Raddish 719; the catalog was built from 2025-26 data. Livestock labels (Ox, Bull, Goat, Sheep, Cow, Hide) are
  not crops. Full list in `v3_evidence.json`.
* The variety label "(Red Nanital)" (335 rows) and every day it pushes over the 20 % line.
* The 113-day empty-page gap (2018-03-20..2018-07-10) and the post-2018 thinning of the feed.
* Rows dated 2022-04-04..2022-06-30 under an old district name for a market whose district changed (window end).

## 6. Validation
* The project's own gate `scripts/validate_candidate_aliases.py` (exit 1, as expected while the historical examples
  stay open): `approved_baseline` pass, `candidate_pending` pass, `preserves_baseline` pass (0 removed or changed),
  `normalized_collision_whitespace_case_scope` pass (0 fold collisions), `authoritative_district_evidence` pass,
  `era_2014_district_names` pass, `current_scoped_coverage` pass (28 districts, 220 markets), **`ingestion_2025_2026_canonical_parity`
  pass (50,062 cached 2025-26 rows normalize to identical content hashes)**, `historical_examples_resolve` FAIL and
  `historical_scopes_unobstructed` FAIL. The five failing examples use the label forms "Atmakur (Nandyal District) APMC",
  "Araku Valley APMC", "Tirupati APMC", "Amalapuram APMC" and "Narasaraopet APMC" under the old district in 2019; the
  stored feed never wrote "APMC" names before 2022 (it writes bare names) and has no Araku or Amalapuram rows, so these
  five are not evidence-backed here. Markapur passes. Added by kind vs the approved table: 11 district, 170 market,
  9 crop, 128 grade, 248 variety.
* Table validates (`AliasTable`), PENDING, every approved row retained, no REVIEW rows, hash reproduced on repeated builds.
* Unit tests (`CD-P03-02b`) and lint pass. **F08 is still blocked** even if you approve v3: the backtest takes only the
  APPROVED alias table, only REPORTED days, a reviewed harvest window per crop (only paddy Kharif has one, and paddy is
  held back by a missing milling factor), and no arrival quantities exist.

## Approval request
I am **not** asking you to approve activation. Decisions are yours:
(a) accept tiers B and C (historical district = what the source reported, market identity = exact name), or hold those
112 rows back; (b) accept the Markapuram-era window start 2014-06-02; (c) the tier-B window end 2022-04-03 is the safe
choice: extending it to 2022-06-30 would add 87 REPORTED days but the backtest would then file those rows under the new
district version (e.g. Vijayawada under Krishna@2022), which is wrong, so do not extend it without changing the attribution;
(d) "(Red Nanital)" yes or no. If you approve, approve by the hash at the top: `410cb3e6…829a`.
