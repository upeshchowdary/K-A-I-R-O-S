# CD-P04-01a Crop cultivation profiles (NOT_STARTED, separate from market mapping)

```yaml
id: CD-P04-01a
master_phase: P04
source_sections: ["§5.1 crop_catalog/crop_varieties/crop_support/seasons", "assignment CD-P04-01"]
requirement_ids: [P04, F01]
status: VERIFIED_LOCAL
implemented_in:
  - src/farmmargin/domain/agronomy/__init__.py
  - src/farmmargin/domain/agronomy/profiles.py
  - data/reference/agronomy/crop_profiles.yaml
  - tests/unit/test_crop_profiles.py
depends_on: [CD-P03-02 crop catalog (data/reference/crops.yaml), CD-P03-03 DES/OGD regional statistics]
```

**Why this is a separate task:** the 60 crops in `data/reference/crops.yaml` are market identities only, and every one has `profile_status: MISSING`. Market mapping approval does not depend on this task, and this task never edits the alias tables.

**Scope (per crop, region and season):**
- crop cycle, sowing and harvest windows, and stage taxonomy;
- yield and cost ranges, and their units;
- the unit used for market sale versus farm measurement.

**Rules:**
- **No invented agronomy.** Every value needs a cited, rights-cleared source: DES cost of cultivation, state agriculture department crop calendars, or university package-of-practices. Each value records its unit, region, season, year and uncertainty.
- **Missing stays missing.** A missing value stays `MISSING`/`UNSUPPORTED` and blocks only the features that need it. It never becomes a default, a national average or a paddy value.
- **Statuses:** a profile is DRAFT, then REVIEWED, then APPROVED. Only an APPROVED profile enables crop-specific features. The owner or an agronomist approves, never the AI.
- **Test failure modes:**
  - a missing profile is reported as unsupported;
  - wrong unit or area definition;
  - a season window that crosses the year boundary;
  - a profile from another region is not reused silently.
