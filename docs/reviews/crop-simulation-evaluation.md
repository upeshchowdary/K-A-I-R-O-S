# Crop Simulation Framework Evaluation — P03 Scientific Review

> Evaluates open-source biophysical crop simulation frameworks before implementing process-based yield simulation in later phases (`M04`/`M05`), per owner decision #6. **Status:** Evaluation complete; **do not present uncalibrated process-model simulation outputs as accurate farm-level yield predictions.**

## 1. Candidate Frameworks Evaluated

| Framework | License | Python 3.12 Support | Primary Strengths | Data Requirements | Key Limitations for AP Smallholders |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **PCSE / WOFOST** (Wageningen) | **EUPL-1.2** (code) / **MIT-like crop YAML** | Pure Python + NumPy/Pandas; runs natively on Python 3.12 | Widely validated potential & water-limited (`WOFOST72_WLP_FD`) modules; clear YAML crop/soil parameter separation; strict daily step API suitable for deterministic offline runs and assimilation | Daily Tmin, Tmax, **solar radiation (kJ/m²/day)**, **early-morning vapor pressure**, **wind speed at 2 m**, rainfall; calibrated cultivar TSUM1/TSUM2 & soil hydraulic curve (`SMFCF`, `SMW`, `SM0`) | Official WOFOST crop library covers rice/maize/cotton/groundnut at temperate/global defaults; **tropical Andhra Pradesh cultivars (e.g., BPT-5204 Samba Mahsuri, MTU-1010) and regional chilli cultivars require multi-season ANGRAU/ICAR phenology calibration** before farm-level yield reporting. |
| **AquaCrop-OSPy** (FAO AquaCrop port) | **GPL-3.0** | Pure Python + NumPy/SciPy (v2.2+ supports Python 3.10–3.12) | Canopy-cover + water-productivity driven (`WP*`), explicitly built by FAO for water-limited yields and irrigation scheduling; aligns directly with **FAO-56 ET0** already implemented in KAIROS | Daily ET0, rainfall, Tmin, Tmax, CO₂, soil horizon hydraulic props; conservative crop parameters | **GPL-3.0 copyleft obligation** if distributed inside proprietary binaries or SaaS; fewer validated South Asian paddy ponding/budd-transplanting presets out-of-the-box without cultivar calibration. |
| **DSSAT / pyDSSAT** | **BSD-3-Clause** (CSM core Fortran/C) | External compiled binary + Python wrapper | Deepest cultivar database (CERES-Rice, CROPGRO-Peanut, CROPGRO-Cotton) used extensively in ICAR/ICRISAT AP studies | Compiled Fortran binary runtime, heavy soil profile (SLPF/SLNI) + management (`X-file`) genetics files (`ECO`/`CUL`) | Binary runtime dependency complicates deterministic pure-Python sandboxing and Windows/Linux reproducible builds; steep calibration barrier without field-trial soil/genetic profiles. |

## 2. Licensing & Architectural Fit Assessment

1. **Deterministic Phase P03 Scope (Implemented Now):**
   - **FAO-56 Penman-Monteith ET0, crop `ETc`, root-zone water balance, USDA-SCS effective rain, GDD, and water stress indicators** (`src/farmmargin/domain/agrometeorology/fao56.py`) require zero copyleft dependencies, zero Fortran binaries, run deterministically in pure Python with full unit traceability, and match all variables verified from **NASA POWER (`ALLSKY_SFC_SW_DWN`, `RH2M`, `WS2M`, `T2M`, `T2M_MAX`, `T2M_MIN`, `PRECTOTCORR`, `PS`)**, **CHIRPS v3**, **ECMWF IFS/AIFS**, and **NOAA GFS**.
2. **Recommended Framework for Later Mechanistic Simulation (`P06`/`P08` Model Phase):**
   - **Recommended candidate: `PCSE` (`WOFOST80_WLP_C` / `WOFOST72_WLP_FD`)** — preferred over AquaCrop-OSPy due to EUPL/permissive boundary clarity vs GPL-3.0, zero external binary runtime unlike DSSAT, and natural alignment with NASA POWER + ECMWF + SoilGrids250m soil hydraulic inputs.
   - **Fallback / Cross-check:** Research-only **AquaCrop-OSPy** benchmarked offline (isolated license review required before bundling into any commercial release).
3. **Hard Adoption Gates Before Any Farm Yield Claim:**
   - **Calibration Gate:** Calibrate phenological heat sums (`TSUM1`, `TSUM2`) and management dates (`sowing_date`) against multi-year AP DES district yield series and ANGRAU/ICAR experimental baselines across agro-climatic zones (Coastal Andhra, Rayalaseema, Godavari/Krishna deltas).
   - **Uncertainty & Honest Framing:** Every output must carry provenance, spatial support caveat (grid cell vs farm field), and calibrated prediction intervals; **uncalibrated simulation outputs must never be presented to farmers as accurate farm-level yield forecasts.**
   - **LLM Separation:** All biophysical math stays deterministic in Python; LLM modules may only narrate persisted numeric indicators.
