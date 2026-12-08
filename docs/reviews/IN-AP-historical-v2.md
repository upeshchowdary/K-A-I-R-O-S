# Historical market alias candidate v2

**Decision on 2026-12-08: PENDING.** Entries SHA-256 is `43ddfdff2cfc03fa201516b9913e44ebdef465efe38d00320b128356c22aab48`. There are 744 rows. All 740 rows in v1 are preserved, including the 729 approved production rows. The four additions express historical reported-district scopes for existing market IDs.

| Market alias | LGD subdistrict code | Historical scope | Current scope |
| --- | ---: | --- | --- |
| Cumbum APMC | 5117 | Prakasam | Markapuram |
| Giddalur APMC | 5133 | Prakasam | Markapuram |
| Kanigiri APMC | 5136 | Prakasam | Markapuram |
| Markapur APMC | 5115 | Prakasam | Markapuram |

NABARD identifies each agricultural market committee in its Prakasam district plan for financial year 2019–20. The 2023 district survey places the corresponding mandals in Prakasam after the 2022 reorganization. G.O.Ms.No.524 transfers the mandals to Markapuram effective December 31, 2025. The district also publishes both Markapur and Markapuram as spellings for the mandal. Sources reviewed December 8, 2026. [NABARD district plan, PDF page 44](https://www.nabard.org/auth/writereaddata/tender/1710184654final.pdf#page=44) · [2023 district survey, Table 1](https://apsac.ap.gov.in/wp-content/uploads/2025/09/DSR-Reports/prakasam.pdf#page=13) · [Gazette](https://markapuram.ap.gov.in/document/markapuram-district-gazette-order/) · [Mandal officers](https://markapuram.ap.gov.in/mpdos/) · [Mandal directory](https://markapuram.ap.gov.in/mandals/)

The cached LGD subdistrict directory associates the four codes with Prakasam. Its district coverage lags the 2025 split. In the project boundary review all four existing market points are VERIFIED and INSIDE Markapuram. The boundary evidence is district-level and cannot certify yard coordinates. Sources on disk are `artifacts/admin/lgd_subdistricts_IN-AP.json`, `data/reference/admin/IN-AP-district-eras.yaml`, and `data/reference/locations/IN-AP.boundary-checks.json`.

For this candidate the old scope applies only to market dates from April 1, 2019 through December 30, 2025 inclusive. The start is a conservative review limit tied to the NABARD plan year. Earlier market operation requires additional evidence. The new rows require a supplied market date and the signed entries hash includes their bounds. Legacy approved aliases retain their original lookup semantics. Alias resolution alone cannot prove that a price was reported.

The candidate resolves the Markapur counterexample at July 1, 2019. Historical lookup still fails for Atmakur (Nandyal), Araku Valley, Tirupati, Amalapuram and Narasaraopet. No transfer from the reported G.O.Ms.No.517 was inferred. The full owner checklist and remaining historical market evidence are outstanding.

Reproduce from the backend worktree using `uv run python scripts/validate_candidate_aliases.py --candidate data/reference/market_aliases/IN-AP.candidate-v2-2014-2025.yaml`. The expected exit code is 1 while the historical gate is open. Run `uv run python -m pytest tests/unit/test_historical_market_dates.py` for the approved-content, current-identity and date-boundary regressions.
