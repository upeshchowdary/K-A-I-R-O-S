# Feasibility study: multi-source soil and groundwater intelligence (2026-12-06)

**Status: feasibility review only. Nothing here is implemented.**
- This extends the plan beyond `docs/MASTER_SPEC.md`. It needs the owner's approval as an ADR, and MASTER_SPEC is not edited.
- All findings come from read-only probes made on 2026-12-06. Raw responses are in `artifacts/fs/` (git-ignored).
- "NOT VERIFIED" means it was not shown to work. It does not mean it doesn't exist.

## 1. Verified data access (Andhra Pradesh)

| Source | Result | Evidence |
|---|---|---|
| **India-WRIS "WRIS API" 1.0** (OpenAPI at `indiawris.gov.in/v3/api-docs`) | **WORKS, no key.** `POST /Dataset/Ground Water Level`. stateName, districtName, agencyName, start and end dates, page and size are required. | CGWB Guntur, 1–3 Nov 2026: 113 values from 10 stations, **telemetric, every 6 h**. Each record has station code, lat/lon, well type, **well depth**, **aquifer type** (Confined/…), value in m, and timestamp. |
| India-WRIS ArcGIS REST (`arc.indiawris.gov.in/server/rest/services/NWIC`) | **WORKS.** | **5,511 AP groundwater stations with coordinates**: CGWB 2,571, AP Groundwater Dept 1,683, APWRIMS 1,257 (806 flagged telemetric). CGWB groundwater-resource layers for 2011–2025 (district stage of extraction, categories); block-level service listed. |
| AP Groundwater Dept / APWRIMS **time series** | **NOT AVAILABLE through any public route.** | The WRIS API returned 0 rows for agencies "Andhra Pradesh GW" and "APWRIMS" (Guntur, Nov 2026). The APWRIMS portal uses undocumented vendor APIs with no published terms. `apsgwd.ap.gov.in` fails TLS and `gwd.ap.gov.in` does not resolve. The "hourly telemetry" claim is unverified. |
| WRIS Soil Moisture and Evapo Transpiration datasets | **NOT VERIFIED for AP.** | 0 rows for Guntur. The agency names are unknown. |
| Soil Health Card | **No open soil-test values.** | data.gov.in has only scheme statistics (cards issued, samples tested). The portal is a JavaScript app with an internal GraphQL API, which must not be scraped. |
| SoilGrids 2.0 (250 m, CC-BY 4.0) | **WORKS, patchy and very uncertain.** | 2 of 3 rural AP points returned values. 14.68°N 77.60°E and Guntur city returned **null**. The 90% intervals are very wide, e.g. clay **2.0%–88.1%** (mean 33.6%) and SOC 3–127 g/kg at 16.05°N 80.10°E. |
| Copernicus STAC (Sentinel-1/2) | **Search works without login.** Downloads need a free CDSE account and token. | 3 Sentinel-1 scenes (S1C and S1D) over a Guntur box in Nov 2026. Quota: 12 TB per 30 days, 4 connections. |
| CLMS Surface Soil Moisture 1 km | **Europe only** (catalogue title). | Global Soil Water Index exists at 12.5 km. Its India coverage is not verified. |
| NASA SMAP L4 (SPL4SMGP v8) | Documented: 9 km, 3-hourly, surface and **root zone (top 1 m)**, latency ≤ 7 days, global. **Access needs NASA Earthdata login. NOT VERIFIED.** | smap.jpl.nasa.gov/data, nsidc.org |
| GRACE/GRACE-FO | Monthly, 0.5° (mascons) to 1° grids. | Regional storage change only, never a well level. |
| NASA POWER | Meteorology verified (CD-P03-03), with EVPTRNS/EVLAND listed. **Reference ET₀ not found in its docs.** | ET₀ must be computed by FAO-56 Penman–Monteith from POWER temperature, humidity, wind and radiation. |

## 2. Capability verdicts

1. **Crop and surface soil moisture from Sentinel-1/2: PARTIAL.**
   - Field-scale **relative** wetness (radar change detection) and canopy water (NDMI) are feasible.
   - **Absolute** volumetric moisture needs ground calibration, and no AP in-situ moisture network was verified, so it is not offered.
   - Only the top ~5 cm is sensed. Dense canopy and steep terrain mean abstain.
   - Revisit is about 3–6 scenes a month, so values are not daily.
2. **SoilGrids property estimation: FEASIBLE as a weak prior.**
   - Always shown with its 5–95% interval and the 250 m support.
   - Null stays missing. It is never called "your soil's fertility".
3. **Soil Health Card and lab reports: FEASIBLE only as optional farmer uploads** (PDF or photo, with consent).
   - Parsed, then confirmed by the farmer or a reviewer.
   - Becomes the field-level truth when present. Nothing is scraped.
4. **AP Groundwater Dept hourly telemetry: BLOCKED.**
   - Station metadata is visible, but no public time series or terms exist.
   - Needs a formal data-sharing agreement or API access from the AP Water Resources / Groundwater Department (an AVIO task).
5. **CGWB / India-WRIS integration: FEASIBLE now** (CGWB telemetric and manual levels, stations, resource categories).
   - **Blocker:** the WRIS terms of use have not been read yet. They must be read before enabling, as was done with GODL.
   - Data-quality rules are needed. The sign convention looks like negative = metres below ground, and one record held a positive outlier (1.0 among −4.9 values). Both must be confirmed from WRIS documentation, not assumed.
6. **Aquifer-aware groundwater depth estimation: FEASIBLE as an area-level model.**
   - About 1 CGWB station per 63 km² (about 1 per 30 km² with all agencies' station locations). AP's hard-rock aquifers vary over tens of metres.
   - Output is **depth-to-water at area level with intervals**. Interpolation never crosses aquifer boundaries. Validation uses spatial block cross-validation.
   - The model abstains where the nearest same-aquifer stations are far away or the interval is too wide.
   - **Never borewell yield or availability.**
   - Aquifer polygons: a WRIS AquiferSystems WMS is referenced, and NAQUIM machine-readability is not verified.
7. **Seasonal groundwater forecast and scarcity risk: FEASIBLE.**
   - Inputs: station history, rainfall (POWER/CHIRPS) and CGWB stage-of-extraction categories.
   - Outputs are probabilistic, backtested on held-out seasons, with stated validity per area.
8. **Root-zone moisture model: PARTIAL.**
   - The FAO-56 water balance is feasible (rain plus computed ET₀ plus soil water-holding capacity).
   - **Blockers:**
     - crop coefficients (Kc) need the reviewed crop profiles (CD-P04-01a, missing);
     - SoilGrids' wide intervals carry through into the soil water-holding capacity.
   - Cross-check: SMAP L4 root zone at 9 km, if Earthdata access is granted.
9. **Soil-, water- and market-aware suitability and irrigation support: FEASIBLE LATER.**
   - Depends on items 5–8, the market prices (CD-P03-02) and the crop profiles.
   - Gives ranked options with intervals and abstention, never guarantees.
10. **Provenance, resolution, freshness, intervals, validation and abstention: SUPPORTED** by the existing architecture:
    - manifests and licence register;
    - `available_at` point-in-time reads and record lineage;
    - location registry with precision and verification status;
    - grid-cell labelling and quality gates.
    - To add: a `spatial_support` field (point, 250 m, 9 km, district) on every derived value, and model cards with validation metrics.

**Without farmer visits, lab tests or hardware:**
- **Possible:** regional groundwater depth with intervals, a scarcity risk category, relative field wetness, crop vigour, and soil-property priors with wide intervals.
- **Not possible:** field-level absolute soil fertility or moisture, or borewell availability. The system will say so and abstain rather than estimate.

## 3. Integration plan (aligned with the AVIO phases; each step gated)

| Phase | Work | Gate before starting |
|---|---|---|
| A: P03 adapters | WRIS groundwater-level adapter (CGWB first) through the existing framework; groundwater stations into the location registry; CGWB resource categories; SoilGrids adapter with intervals | Owner approves this ADR; WRIS terms read and accepted |
| B: P06 | Sentinel-1 change-detection wetness index and Sentinel-2 NDVI/NDMI per field polygon, with quality gates (cloud, canopy, terrain, small fields) | CDSE account (owner/AVIO); field polygons (P04) |
| C: P05 models | Aquifer-aware depth model, seasonal forecast, FAO-56 water balance, each with a model card and spatial-CV validation | Phase A data history; aquifer polygons; crop profiles for Kc |
| D: P07/P09 | Suitability and irrigation decision support | Phases A–C validated; crop profiles approved |
| Optional | AP Groundwater Dept telemetry | Formal data-sharing agreement |
| Optional | SMAP L4 root zone | Earthdata login |

**Never:**
- fabricated values;
- a regional estimate shown as a field measurement;
- a guaranteed borewell, or any statement of borewell yield;
- use of a private or undocumented API without written permission.

## 4. Research update (2026-12-07): evidence classes, legal use, suitability

**Every soil or groundwater value carries exactly one evidence class.** Classes are never merged, and none is shown as another:

| Class | Examples | May be shown as |
|---|---|---|
| LAB_MEASURED | Soil Health Card or lab report for the farmer's own field (uploaded with consent, confirmed) | That field's measured value, with test date and lab |
| FIELD_OBSERVED | A farmer's or agronomist's own observation or reading | An observation, with who and when |
| REGIONAL_OBSERVED | CGWB well levels (point stations), district groundwater categories | Values at a station or for a region, with distance and aquifer; never "your borewell" |
| MODELLED | SoilGrids 250 m priors, satellite wetness indices, our interpolations | An estimate with interval, support (250 m, 9 km, district) and model card; never "your soil" |

**Licensing status:**
- **SoilGrids 2.0:** CC-BY 4.0. Verified 2026-12-06 and owner-accepted for pilot development. Legally usable now. Scientifically a weak prior: very wide 90% intervals, and nulls at some AP points.
- **Soil Health Card:** no open soil-test values. Field values only through farmer uploads with consent. Nothing is scraped.
- **CGWB groundwater levels (via India-WRIS):**
  - The 2013 Hydro-Meteorological Data Dissemination Policy allows free download of unclassified CGWB/CWC data by registered users, with source acknowledgement.
  - India-WRIS-specific terms were not found.
  - Commercial-use conditions are unclear.
  - Decision: **not enabled.** The permission request in `docs/drafts/india-wris-permission-request.md` should be extended to the groundwater level dataset before sending.
- **NWIC/NWDP datasets:** "Other (Open)" with no terms. Same treatment.
- **AP Groundwater Dept / APWRIMS:** no public time series or terms. Needs a data-sharing agreement (AVIO).

**Scientific suitability:**
- Station levels support regional depth-to-water with intervals, only within the same aquifer.
- Borewell yield or availability is never inferred.
- Point-in-time reads (`available_at`) apply to every class, so models train only on what was known at the time.

**Next independent step, needing no new rights:** a SoilGrids adapter that keeps quantiles as uncertainty and nulls as missing. It waits only for the owner's go-ahead on Phase A of this study.
