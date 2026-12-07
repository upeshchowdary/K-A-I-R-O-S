# DRAFT, NOT SENT: permission request to India-WRIS / NWIC

**Status:** SHELVED 2026-12-07: OpenStreetMap was chosen for boundaries, so this request is not needed. Kept for reference only; never send without the owner's approval, from the owner's own account.

---

**To:** National Water Informatics Centre (NWIC), Ministry of Jal Shakti, India-WRIS team

**Subject:** Request for permission to use India-WRIS administrative boundary and Census 2011 settlement layers in an agricultural decision-support product

Dear Sir/Madam,

AVIO is developing FarmMargin AI, a decision-support service for farmers, starting with Andhra Pradesh. We request written permission to use the following India-WRIS ArcGIS REST layers, published under `arc.indiawris.gov.in/server/rest/services/Admin/Administrative_Data/MapServer`:

| Layer | ID | Intended use |
|---|---|---|
| State_NWIC | 4 | Checking that market and farm locations lie inside Andhra Pradesh |
| District_NWIC | 5 | Point-in-time checks of district membership |
| SubDistrict_NWIC | 6 | Point-in-time checks of mandal membership |
| Census_Town_2011 | 1 | Independent reference points for market towns, historical context only |
| CensusVillage_2011 | 2 | Independent reference points for villages, historical context only |
| DISTRICTHQ | 0 | Cross-checking district headquarters |

We ask you to confirm, for each layer:

1. **Internal validation:** may we store copies internally to check the coordinates of about 220 agricultural markets and later farm locations?
2. **Automated processing:** may we retrieve the layers by automated, rate-limited requests? Please also state any limits on frequency or volume.
3. **Derived data:** may we keep derived records in our product database (for example "market X lies in district Y on date D"), with attribution to India-WRIS?
4. **Commercial use:** may we use the layers in a commercial product offered to farmers and agricultural businesses?
5. **Redistribution:** we do not intend to redistribute the layers themselves. Please state any restrictions on showing derived results, maps or district names to our users.
6. **Attribution and version:** what attribution wording do you require? What are the boundary vintage and the update schedule of each layer, in particular whether the December 2025 Andhra Pradesh districts (Markapuram and Polavaram) are included?

**Our safeguards:**
- We keep source, version, access date and licence with every derived record.
- We never present regional or administrative data as field measurements.
- We will follow any conditions you specify.

Yours faithfully,
[Name, designation, organisation, contact: to be filled by AVIO]

---

**Internal notes, not part of the letter:**
- The 2013 Hydro-Meteorological Data Dissemination Policy (cwc.gov.in/sites/default/files/hddp2013.pdf) covers CWC/CGWB hydro-met data. It does not clearly cover these boundary and Census layers.
- No IndiaWRIS-specific terms of use were found on 2026-12-07.
- Until a reply is received, these layers are not ingested, bulk-downloaded, persisted or redistributed (owner decision, 2026-12-07).
