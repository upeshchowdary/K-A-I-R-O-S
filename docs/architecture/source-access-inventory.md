# External Data & Provider Access Inventory (AG01)

> **Provisional Scope Notice:** Andhra Pradesh, paddy-first, Telugu-first (with Hindi/English) is recorded as **provisional development scope only** per `docs/MASTER_SPEC.md` §1.3 and §15.2. There is **no claim** of AVIO approval, free production hosting, commercial license clearance, or field validation.

## 1. Public & Partner Data Sources (`docs/MASTER_SPEC.md` §6.1)

| Source | Official Master Reference | Role | Current Status | Required Permissions / Prerequisites | Blockers |
|---|---|---|---|---|---|
| AGMARKNET / OGD Market Prices | `https://data.gov.in/resource/variety-wise-daily-market-prices-data-commodity` | Daily mandi min/max/modal prices & arrivals | `NOT_INTEGRATED` | `OGD_API_KEY`, verified `OGD_RESOURCE_ID`, data.gov.in commercial/redistribution terms review | Adapter + BLOCKED manifest built (CD-P03-02). Key + resource ID in local `.env`; Schema verified 2026-12-06 for variety-wise resource 35985678-0d79-46b4-9ed6-6f13308a1d24. The opt-in live smoke test passes (17,336 rows/day, no drift, 0 invalid or conflicting rows). The project owner accepted GODL-India on 2026-12-06 for the pilot, subject to dataset conditions and company authorization. Attribution (AGMARKNET / DMI via data.gov.in) is required on every surface that shows these prices. It remains BLOCKED only on the reviewed pilot alias tables (aliases pending) |
| e-NAM | `https://www.enam.gov.in/` | Market context & authorized price/trade data | `NOT_INTEGRATED` | Official agreement / API authorization (no assumed public trading API) | No partner/portal agreement (`BLK-006`) |
| IMD | `https://api.imd.gov.in/public/` | Official weather forecast & district nowcast/warnings | `SUPERSEDED` | See ADR-0006 (`0006-imd-superseded-weather-sources.md`) | Superseded by ECMWF IFS/AIFS, NOAA GFS, Open-Meteo, GDACS, NASA POWER, CHIRPS v3 |
| ECMWF IFS & AIFS (Open Data) | `https://data.ecmwf.int/forecasts/` | Primary NWP (`ifs`) and AI (`aifs-single`) 0.25° forecasts | `IN_PROGRESS` | CC BY 4.0 attribution; index + byte-range GRIB2 | Being wired in P03 |
| Open-Meteo | `https://api.open-meteo.com/` | Lightweight forecasts & agricultural variables | `IN_PROGRESS` | CC BY 4.0 data; free tier non-commercial/personal project limits only | Commercial deployment requires self-hosting (AGPL-3.0) or commercial license |
| GDACS | `https://www.gdacs.org/gdacsapi/` | Cyclone, flood and drought event intelligence (non-IMD) | `IN_PROGRESS` | Public disaster feed attribution | Never labelled official government warning |
| NOAA GFS | `https://www.ncei.noaa.gov/products/weather-climate-models/global-forecast` | Gridded forecast fallback (never labeled official local warning) | `NOT_INTEGRATED` | Public data terms verification; download budget policy | Deferred to Codex `P03` |
| NASA POWER | `https://power.larc.nasa.gov/` | Historical weather & solar radiation for crop simulation | `NOT_INTEGRATED` | Public API rate/citation terms check | Deferred to Codex `P03` |
| CHIRPS | `https://www.chc.ucsb.edu/data/chirps` | Historical rainfall grids & anomaly features | `NOT_INTEGRATED` | License/attribution check | Deferred to Codex `P03` |
| Copernicus Data Space (CDSE) | `https://documentation.dataspace.copernicus.eu/APIs.html` | Sentinel-2 reflectance/QA & Sentinel-1 radar via STAC/OData | `NOT_INTEGRATED` | `CDSE_*` client credentials, quota & commercial terms verification | No credentials (`BLK-006`) |
| USGS Landsat | `https://www.usgs.gov/landsat-missions` | Long-history surface reflectance & QA masks | `NOT_INTEGRATED` | Public terms & STAC endpoint verification | Deferred to Codex `P03`/`P06` |
| SoilGrids | `https://soilgrids.org/` | Soil covariates & uncertainty (not lab soil test) | `NOT_INTEGRATED` | CC-BY 4.0 / terms verification | Deferred to Codex `P03` |
| DES Agriculture / data.gov.in | `https://desagri.gov.in/`, `https://data.gov.in/` | District crop area, production, yield, cost surveys | `NOT_INTEGRATED` | Publication rights & boundary revision harmonization | Deferred to Codex `P03` |
| FAOSTAT | `https://www.fao.org/faostat/en/#data` | National macro crop statistics | `NOT_INTEGRATED` | Public data license check | Deferred to Codex `P03` |
| ICAR / State Ag Universities (AP) / CGIAR / ICRISAT | `https://icar.gov.in/` | Reviewed crop practices, calendars, trial parameters | `NOT_INTEGRATED` | Publication rights check & agronomist curation | No agronomist reviewer assigned (`BLK-005`) |
| PPQS / CIBRC | `https://ppqs.gov.in/` | Registered crop protection products & label rules | `NOT_INTEGRATED` | Authorized document ingestion & reviewer encoding | No reviewer / structured rule table (`BLK-005`) |
| myScheme / PM-KISAN / State Portals | `https://www.myscheme.gov.in/`, `https://pmkisan.gov.in/` | Official government scheme eligibility text & rules | `NOT_INTEGRATED` | Authorized curation & domain allowlist verification | No reviewer / official curation (`BLK-005`) |
| PlantVillage / PlantDoc | GitHub `spMohanty/PlantVillage-Dataset`, `pratikkayal/PlantDoc-Dataset` | Crop image pretraining & field challenge evaluation | `NOT_INTEGRATED` | Dataset license audit; local expert-labeled field images needed | Deferred to Codex `P06` |
| AI4Bharat / IndicTrans2 | `https://ai4bharat.iitm.ac.in/`, `github.com/AI4Bharat/IndicTrans2` | Telugu/Hindi/English ASR, translation, corpora | `NOT_INTEGRATED` | Weight & dataset license audit, dialect evaluation | Deferred to Codex `P06` |
| Digital Green / FarmerChat | `https://digitalgreen.org/` | Candidate agriculture QA benchmark | `NOT_INTEGRATED` | Dataset download availability & license verification | Unconfirmed access (`BLK-006`) |
| ISRO / Bhuvan / State Surveys | — | Research candidates for local acreage & cost/yield calibration | `NOT_INTEGRATED` | Registry approval, access/licensing confirmation | Access & coverage unconfirmed (`BLK-006`) |
| AVIO Internal APIs / Exports | — | Catalog, supplier quotes, orders, receipts, farmer consent/records | `NOT_INTEGRATED` | AVIO partner docs, sandbox URL, auth scopes, webhook specs, legal approval | No internal docs or credentials (`BLK-005`/`BLK-006`) |
| Farmer-Provided Measurements | — | Field boundaries, soil labs, expenses, invoices, harvests | `NOT_INTEGRATED` | Authenticated consent, tenant RLS, privacy retention approval | Out of Stage 01 scope (`P02+`) |

## 2. LLM, Compute & Developer Provider Access Checklist

| Provider / Platform | Role | Status | Required Checks / Permissions | Blocker |
|---|---|---|---|---|
| Groq | Free-tier remote inference candidate (public/synthetic only) | `NOT_INTEGRATED` | `GROQ_API_KEY`, rate limits, data privacy/terms review | No key or terms sign-off (`BLK-006`) |
| Gemini | Free-tier remote inference candidate (public/synthetic only) | `NOT_INTEGRATED` | `GEMINI_API_KEY`, pricing/terms verification | No key or terms sign-off (`BLK-006`) |
| OpenRouter | Multi-model remote router candidate | `NOT_INTEGRATED` | `OPENROUTER_API_KEY`, model allowlist, zero-paid guard | No key or terms sign-off (`BLK-006`) |
| Local Ollama / llama.cpp | Private/offline inference runtime | `NOT_INTEGRATED` | Local runtime install, quantized weight license & Telugu/JSON eval | Deferred to Codex `P08` |
| Kaggle / Colab | Conditional GPU training workspace (public/synthetic only) | `NOT_INTEGRATED` | Account quota verification; no private farm data | Deferred to Codex `P05`/`P06` |
| OIDC / Keycloak | Production authentication & RBAC | `NOT_INTEGRATED` | `OIDC_ISSUER`, `OIDC_AUDIENCE`, AVIO identity policy | Out of Stage 01 scope (`BLK-005`) |
