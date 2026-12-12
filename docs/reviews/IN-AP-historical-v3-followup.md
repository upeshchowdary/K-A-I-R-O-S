# IN-AP historical alias v3: follow-up after the owner's development decisions (2026-12-12)

Candidate hash is unchanged and still PENDING (no approval fields):
`410cb3e6418b3d63b4e733a4f5a193adaff5529b0c45c9df210f23455843829a` (project `AliasTable.entries_sha256`).
The approved production table is untouched. These decisions are development decisions, not hash approval.

## A-D: decisions applied
* A. Tier B and C rows stay, with their tier in the evidence file. The district is **source-reported**, not a verified
  historical territorial membership. Counts of market rows: tier A (name found among LGD mandals of the same district)
  54, tier B (district changed, windowed) 85, tier C (name only) 27, **quarantined (no exact name) 25 labels**.
  None is "independently verified"; tier A is the best-corroborated. The backtest takes the region from the row's own
  reported district resolved by date, never from these tiers, so an uncertain row cannot move a price into another
  territory; a row whose label does not resolve is dropped and counted.
* B. 2014-06-02 is an administrative-validity bound only. The earliest observed trading date per market is kept apart
  in `v3_evidence.json` (`first`, `last`). Nothing is fabricated before it.
* C. "(Red Nanital)" (335 rows) stays withheld. Research: the AGMARKNET v1 master (`agmarknet_v1_filters.json`) lists
  variety "Red Nanital" under Potato (commodity 24). The feed writes the string with brackets. Spelling similarity alone
  is not a merge, so it stays quarantined until the owner accepts the master record as sufficient. Only 2 variety labels
  of 435,796 variety-bearing rows are absent from the master (this one, and "Basamti Dawat", 1 row).
* D. The tier-B window still ends 2022-04-03. The repository holds no 2014 to 2022 mandal-level transition mapping
  (admin-history links are PENDING or absent), so the extra 87 days stay unattributed and quarantined.

## E: remaining historical data work
1. **25 market labels (44,035 rows):** not researched to a decision here. No official APMC directory is in the
   repository, and none of the 25 has an exact canonical name. They stay quarantined; no guesses.
2. **63 commodity codes (13,992 rows): important finding.** The old feed's `Commodity_Code` is NOT the AGMARKNET v1
   master's id: only 20 of 119 feed labels equal the master name for the same number (e.g. feed code 39 = Turmeric,
   master 39 = Coriander(Leaves)). So codes cannot be looked up in the master, and the 9 existing crop rows are
   safe only because each label was checked against the catalog crop name. 52 of the 63 labels do equal exactly one
   master commodity name, but a crop needs a reviewed catalog entry (profile, units, season), which is a data
   decision, not a mapping. They stay unresolved. Nothing was merged.
3. **Varieties and grades:** against the master, 435,460 of 436,172 variety-bearing rows with a master commodity are
   confirmed for that commodity (the 336 others are the two labels above); 6,376 rows have no master commodity.
   Grades: the master's grade names are generic (FAQ, Medium, Grade A...) and only 196,251 rows match them per
   commodity; 239,545 do not, so the grade rows remain **unreviewed label-identity rows**, not verified equivalence.
4. **Guntur / Duggirala turmeric:** 4 keys, 8 rows, same market, date, variety and grade with different prices. They
   are rejected as `CONFLICTING_DUPLICATE` and never averaged. This detects a conflict, not which price is right.
5. **Two failing validator checks** stay failing and unweakened. They assert that five 2019 examples written as
   "<name> APMC" resolve; the stored feed never wrote those forms and has no Araku or Amalapuram rows. They remain
   explicitly unverified.
6. **113 empty days (2018-03-20 to 2018-07-10):** not re-fetched in this pass. They stay unknown reporting gaps, never
   zero trading.
7. **Selection bias of the 20 % day rule (v3, rows in rejected days / all rows):** 2022 48.5 % (4,644 of 9,567),
   2019 9.6 %, 2018 5.2 %, 2015 1.7 %, 2021 0.5 %, others about 0. By district: Kurnool 5.8 %, Chittor 4.8 %,
   West Godavari 2.4 %, Guntur 1.9 %, East Godavari 1.7 %, Visakhapatnam 1.7 %, the rest under 1 %. By crop (at least
   1,000 rows): Lime 11.4 %, Mango 10.3 %, Bitter gourd 7.4 %, Green Chilli 6.6 %, Jowar 5.2 %. So 2022, Kurnool and
   Chittor and some vegetables and fruits are under-represented; any 2022 result is biased and should not be pooled
   with earlier years without saying so. Sparse years (2020 to 2022) have only 26 to 35 markets reporting.

## F: F08
1. **Paddy milling factor.** Sourced candidate, not applied: the custom-milling norms are 67 kg raw rice and 68 kg
   parboiled rice per 100 kg paddy (Gokak Committee 1994, kept by the Tariff Commission; cited in CAG Report 31 of
   2015). Unit: kg rice per 100 kg paddy. Applicability: FCI custom-milling payment and levy, not a measured regional
   outturn; contested by state governments; I found no current DFPD notification confirming it. So it is **not** a
   universal conversion factor and is not wired in. A reviewed regional factor is needed before a DES rice row can be
   compared with paddy.
2. **Harvest windows.** Only `paddy-common KHARIF` is REVIEWED; groundnut and the other profiles are DRAFT. The only
   source found is the state's weekly crop-stage reports (apagrisnet.gov.in), which are year-specific snapshots, not
   a calendar, so I did not turn them into windows. No window was added.
3. to 6. **Eligibility.** The last backtest (2026-12-10, before v3) evaluated 0 of 4,394 cells: 3,620 CROP_NOT_MAPPED,
   774 UNIT_BLOCKED_CROP (rice, cotton, coconut, groundnut, jute, areca/cashew basis), and every cell also lacks
   arrivals (confidence capped LOW). Eligible crop/region/season combinations today: **none**. With the pending crop
   aliases the dry run adds HARVEST_WINDOW_MISSING (325 cells). Blocked reasons per combination are in
   `artifacts/f08_backtest/2026-12-10/report.json`. Not done: building review partitions under the v3 hash and
   rerunning the research backtest in isolation; it needs the owner's alias approval to count as a headline.

## Not done, and why
Market-label research (needs sources I do not have), catalog expansion, harvest windows, 113-day recovery, isolated
backtest rerun. None was faked. Concurrent session files (CDSE manifests, `refresh_regional_map_weather.py`) were not
touched or staged; its lint failure predates and is unrelated to this change.
