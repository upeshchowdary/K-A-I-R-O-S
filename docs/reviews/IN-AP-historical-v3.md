# IN-AP historical alias candidate v3 (`PENDING`; not approved, not active)

**Entries SHA-256 (the project's own `AliasTable.entries_sha256`): `dd7e2523bd934d33d4574ab061d1f6d31d93bcd31f63e4202de9b231fee28855`**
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
442,172 raw rows, all stored pages (sha256 of the sorted row stream is in `audit.json`). Four
reported State/District/Market/Commodity/Variety/Grade combinations repeat with different prices
(4 conflicting keys, 8 rows, all Guntur / Duggirala / Turmeric) and five repeat identically
(9 excess rows in total): these are quarantined by the batch rules, never averaged.

| Table | Rows mapped | Unmapped | Ambiguous | Coverage |
| --- | ---: | ---: | ---: | ---: |
| approved production | 0 | 442,172 | 0 | 0.0 % |
| candidate v2 (4 added rows) | 0 | 442,172 | 0 | 0.0 % |
| **candidate v3** | **383,231** | **58,941** | **0** | **86.67 %** |

Why 0 %: the old feed writes bare market names ("Ichapuram") where the approved table has "Ichapuram APMC",
and the district scope of 2015-22 rows is the old district. So v2 could never have worked on this data.
v3 failures: 44,949 rows at market (26 label pairs below) and 13,992 rows at crop (63 commodity codes
not in the crop catalog). Variety and grade fail on **0** rows.

Coverage by year (v3): 2015 84.85 %, 2016 86.46 %, 2017 88.29 %, 2018 87.23 %, 2019 86.11 %,
2020 92.38 %, 2021 91.88 %, 2022 72.58 % (the last because rows dated after 2022-04-03 under an old
district name stay unmapped for markets whose district changed: see rule B).
By district (v3, old names as reported): Nellore 99.99, Anantapur 98.03, Visakhapatnam 96.50,
Vijayanagaram 94.59, Guntur 94.48, Kurnool 92.79, Cuddapah 87.36, West Godavari 87.52,
Srikakulam 86.57, Prakasam 85.62, East Godavari 80.27, Krishna 80.21, Chittor 64.30.
By market: 191 reported labels; 78 are below 100 %, 26 are at 0 %. By crop: 119 labels; 21 at 100 %,
63 at 0 % (codes missing from the catalog). Full tables: `audit.json`.

## 2. What v3 adds to v2 (1,295 rows = 744 − 4 restated + 165 + 9 + 249 + 128 + 4)
* **165 market-label rows** (exact label identity, see rules). Evidence tiers: A 53, B 85, C 27.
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
* **249 variety rows and 128 grade rows** by the approved table's own convention (id = slug of the label,
  scoped to the crop). No two different labels share an id (none were merged); "Medium" and "FAQ" stay two grades.
* **The four Markapuram-era rows restated** (item 1).

## 3. Rules (each checkable in `v3_evidence.json`)
1. Market: the label (a trailing "(AP)" tag dropped) + " APMC" must name exactly one canonical market. No fuzzy or
   transliteration match. The district scope is the one the source reported.
2. Tier A (53): the LGD sub-district cache lists a same-named mandal in the market's current district and that is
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
4. **Dry run**: section 1.
5. **Totals**: section 1 (raw 442,172; mapped 383,231; unmapped 58,941; ambiguous 0; duplicates 9; conflicts 4 keys /
   8 rows); by year/district/market/crop in `audit.json`.
6. **Day count**: section 0.
7. **Commodity/variety/grade**: 119 commodity labels (9 mapped by code, 63 not in the catalog, the rest already in
   the table), 249 variety and 128 grade rows by label identity, none merged. Rythu Bazar markets stay separate
   from APMC markets (unresolved).
8. **Temporal leakage**: baselines use strictly earlier seasons of the same region version; a prior price window
   still open when the target opens is skipped; production of another region version never enters a baseline;
   new tests cover each (two mutations of the code fail them). Limit stated in every report now (`timing`):
   official production figures are published after the harvest, so the backtest shows association, not foresight.
   Backfilled price rows carry an ingestion time as `available_at`, so a live as-of query never sees them early.
9. **Approved table**: unmodified (hash pinned in `tests/unit/test_historical_alias_candidate.py`).
10. **Hash**: at the top.

## 5. Unresolved (left out, not guessed)
* **26 market label pairs, 44,949 rows** (first 25 have no exact canonical name; Rompicherla matches two markets):
  Chittor: Bangarupalem 2,086, Chittor(Rythu Bazar) 1,975, Thottambedu 912, Tirupati 1,989, Vayalapadu 2,154,
  Vepanjari 981, Rompicherla 914; Cuddapah: Koduru 2,034; East Godavari: Allavaram 875, Kakinada 938, Kothapeta 2,611,
  Sampara 1,816, Tellarevu 934; Guntur: Pidugurala(Palnadu) 1,706; Krishna: Malleswaram 2,971, Movva Hqs 2,358,
  Penamaluru 1,108; Kurnool: A.A.Nagar,Kurnool,RBZ 5, Atmakur 3,738, Kurnool(Rythu Bazar) 49; Prakasam: Martur 2,856,
  Ongole(Rythu Bazar) 2,673; Srikakulam: Sompeta 1,887; West Godavari: Eluru(P.Sri.Mkt),RBZ 992, Eluru-II,RBZ 944,
  Gopalavaram 1,867. Atmakur under Kurnool most likely is Atmakur (Nandyal District) APMC, and Tirupati is likely
  Tirupati APMC, but nothing on file settles either; the owner can approve single explicit aliases.
* **63 commodity codes** not in the crop catalog (13,992 rows), led by Bhindi 2,197, Carrot 1,932, Cucumbar 1,389,
  Bitter gourd 1,155, Groundnut pods (raw) 1,002, Groundnut (Split) 994, Copra 921, Beetroot 777, Coriander(Leaves)
  763, Raddish 719; the catalog was built from 2025-26 data. Livestock labels (Ox, Bull, Goat, Sheep, Cow, Hide) are
  not crops. Full list in `v3_evidence.json`.
* The 113-day empty-page gap (2018-03-20..2018-07-10) and the post-2018 thinning of the feed.
* Rows dated 2022-04-04..2022-06-30 under an old district name for a market whose district changed (window end).

## 6. Validation
Table validates (`AliasTable`), PENDING, every approved row retained, no REVIEW rows, hash recomputed twice with the
same result. Ruff, mypy and the unit tests listed in `docs/requirements.csv` (CD-P03-02b) pass.

## Approval request
I am **not** asking you to approve activation. Two decisions are yours before anything is active:
(a) accept tiers B and C (historical district = what the source reported, market identity = exact name), or tell
me to hold those 112 rows back; (b) accept the Markapuram-era window start 2014-06-02. The F08 backtest needs
the crop catalog extended before it can use most vegetables, and still has too little price history after 2018.
Approval, if you give it, is by the hash at the top: `dd7e2523…8855`.
