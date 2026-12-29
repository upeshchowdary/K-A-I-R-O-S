# IN-AP market mapping verification: final report (2026-12-06, second pass)

**Approval: PENDING.** This is AI review evidence. The owner records the approval.

- **Approved in principle** by the owner on 2026-12-06, subject to the targeted checks, which all passed (below).
- **Candidate version for final approval:** `entries_sha256 = 55ab917a66ea42a8463556479a8801550b2f30b257166d02a4d5e58354bc93c1` (729 entries).
- **How the approval is pinned:** the approval records this hash. If the table changes afterwards, it is refused for live use until it is reviewed again.

Result: **729 / 729 mappings verified, 49 corrections, 0 unresolved.** The 50,062 harvest rows (2025-12-06 to 2026-12-05) all resolve, and 0 of 354 days would be held back. Reproduce with:

```
uv run python -m scripts.build_market_mappings artifacts/ogd_ap_365d.csv "Andhra Pradesh" IN-AP
uv run python -m scripts.verify_market_mappings artifacts/ogd_ap_365d.csv "artifacts/ogd_india_*.csv" IN-AP
uv run python -m scripts.explain_market_conflicts artifacts/ogd_ap_365d.csv IN-AP
```

## Corrections added in this pass (4)

The source relabelled four markets. Each relabel is merged into one stable market ID only when all three tests pass:
- name evidence;
- a handover, where the old label stops within 60 days of the new one starting;
- **identical prices on every overlapping row.**

| Old label → kept identity | Identical overlap rows | Handover |
|---|---|---|
| Divi APMC → Divi (HQ-Avanigadda) APMC | 9/9 | 35 days |
| Atmakur(SPS) APMC → Atmakur (SPSR Nellore District) APMC | 24/24 | 43 days |
| Ravulapelem APMC → Ravulapalem (Kothapeta APMC) | 137/137 | 25 days |
| Cuddapah APMC → Kadapa | 57/57 | 44 days |

**Atmakur (Nandyal District) APMC stays separate.** It shares 129 trading days with the Nellore Atmakur but 0 identical price rows, so it is a different market.

The verifier now fails any future table if two unmerged labels show this relabel pattern, or if a merge lacks this evidence. The 49 corrections are the 45 from the first pass plus these 4.

**Kept separate, flagged for monitoring.** 13 market pairs show ≥90% identical prices but trade at the same time with no handover. Examples are Chodavaram~Madugula and Kurupam~Parvathipuram. These look like shared district price postings in the source, not one market. They are not merged, because there is no evidence they are one market (`shared_price_postings` in the evidence JSON). The quality checks in CD-P03-05 should watch them.

## Official sources (item 1)

- **Primary source read in full:** G.O.Ms.No.524 Revenue (Lands-IV), 30.12.2025, final notification in Prakasam District Gazette Extraordinary No.230.
  - It forms Markapuram district from 21 Prakasam mandals, in force 31 Dec 2025 ([PDF](https://cdn.s3waas.gov.in/s38f7d807e1f53eff5f9efbe5cb81090fb/uploads/2026/01/17678549325255.pdf), listed on [markapuram.ap.gov.in](https://markapuram.ap.gov.in/document/markapuram-district-gazette-order/)).
  - It is recorded in `data/reference/admin/IN-AP-district-eras.yaml` and enforced by the verifier.
  - All 6 markets named after its mandals (Cumbum, Giddalur, Kanigiri, Markapur, Podili, Yerragondapalem) have Markapuram as their current district.
- **Also official:**
  - [polavaram.ap.gov.in](https://polavaram.ap.gov.in/about-district/administrative-setup/mandal-tahsil/) mandal list (Rampachodavaram and Chinturu divisions);
  - [markapuram.ap.gov.in/mandals](https://markapuram.ap.gov.in/mandals/) (21 mandals, matching the G.O.);
  - G.O.Ms. No. 170 (26 May 2025), the name "YSR Kadapa".
- **Not obtainable automatically:**
  - LGD district codes sit behind a CAPTCHA ([lgdirectory.gov.in](https://lgdirectory.gov.in/globalviewdistrictforcitizen.do)).
  - The Polavaram G.O. for Dec 2025 is not published on its district site.
  - The AP Agricultural Marketing Department sites do not resolve or refuse connections.
  - AGMARKNET's site is a JavaScript application with no readable market or commodity code list.
  - For these, the evidence stays the source's own codes plus the district pages.

## Historical boundaries and identity (item 3)

- **Raw labels kept on every record.** Each published record keeps the district and market labels exactly as the source reported them (`reported` lineage). These labels are outside the fact's hash, so a double report or relabel never creates a conflict. They are served as `source_reported` by `fm.market_prices_as_of`, and tests cover this.
- **District eras.** `IN-AP-district-eras.yaml` defines three eras: 2014-06-02 to 2022-04-03 (13 districts), 2022-04-04 to 2025-12-30 (26), and from 2025-12-31 (28). A district label is read with the era in force on its date.
  - Prices are keyed by market, so boundary changes never rewrite history.
- **Reported ranges per market.** `data/reference/markets/IN-AP.yaml` now records, for each market, every district it was reported under with first and last seen dates.
  - Example: Hindupur was filed under Ananthapuramu until 2026-02-23 and under Sri Sathya Sai afterwards. That is a lag in source labelling; the market moved district in 2022.

## The 115 rejected rows (item 4)

| Measure | Value |
|---|---|
| Conflicting groups | 57: 56 pairs plus 1 triple (2×56 + 3 = 115 rows) |
| Same district and market label inside the group | 56 of 57, so these are genuine double postings with different prices in the source |
| Different labels | 1. Rapur APMC, 24 Apr 2026: the same prices filed under "Nellore" and "SPSR Nellore", plus a third "Nellore" row with a different minimum price |
| Which prices differ | max+modal 25, all three 15, min+modal 12, modal only 2, min only 2, max only 1 |
| Most affected markets | Nandigama 9, Chintalapudi 8, Hindupur 5, Rajanagaram 4 |
| Most affected crops | paddy 13, maize 11, lemon 10, dry chillies 6 |

All rows in each group are quarantined, which is 0.23% of rows. No value is chosen or averaged. A later correction from the source publishes normally.

## Commodities (item 5)

All 60 crop codes were checked against 5 all-India days: 2026-02-16, 2026-03-02, 2026-04-13, 2026-05-04 and 2026-12-05, about 111k rows. No name maps to more than one code anywhere.
- **The 5 commodities missing from the first cross-check day are now confirmed nationally:**
  - Castor Seed (123): Gujarat, Rajasthan, Karnataka;
  - Jaggery (151): Karnataka;
  - Red Gram (7): Gujarat, Telangana, Rajasthan;
  - Tamarind Seed (208): Karnataka, Maharashtra, Telangana;
  - Sunflower Seed (285): reported only from AP, so the evidence is the source code alone.
- **2 more AGMARKNET renames were found** in national data:
  - code 260, Arhar Dal(Tur Dal) → Red gram split/Arhar dal/Tur dal (Apr–May 2026);
  - code 182, Jack Fruit ~ Jack Fruit(Ripe).
- **Rename rule:** a different national name under the same code is accepted only if it shares a word with the AP name. Otherwise the verifier fails.

## Crop profiles (item 6)

Crop profiles are not part of the mapping. They are tracked in `.agent/tasks/CD-P04-01a-crop-profiles.md`, and all 60 crops stay `profile_status: MISSING`. Nothing is defaulted or invented.

## Remaining issues

1. **LGD codes:** not attached, because the site needs a CAPTCHA. This needs a manual download (see the handover).
2. **Polavaram G.O. for Dec 2025:** not found on an official site. The district is supported by its official site and news reports.
3. **Kept-separate commodities:** Red Gram (7), Jaggery (151) and Sunflower Seed (285) are separate from codes 49, 74 and 14. Whether to join their histories is a P05 decision.
4. **Data before 2014-06-02:** reported under undivided Andhra Pradesh. It must be scoped before any backfill of it (CD-P03-05).
