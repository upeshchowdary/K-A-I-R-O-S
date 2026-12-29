# Andhra Pradesh market mapping review (IN-AP)

Generated 2026-12-06 from 2025-12-06..2026-12-05 (354 market days, 50062 rows). Approval: **PENDING**. Live ingestion stays disabled until the project owner approves this table.

| kind | entries |
|---|---|
| state | 1 |
| district | 31 |
| market | 241 |
| crop | 62 |
| variety | 224 |
| grade | 170 |

Entries needing review: **0**. Rows resolvable with MAPPED entries only: **50062/50062 (100.0%)**.

## Dry run through the real normalizer and quality gates

Days that would be held back: **0** of 354. Row rejections by reason: CONFLICTING_DUPLICATE 115.

## Flagged for review

| kind | alias | scope | proposed id | reason |
|---|---|---|---|---|
| — | none | | | |

## Unsupported or unclassified commodities (stored, not used by crop features)

| commodity | category | support |
|---|---|---|
| Bengal Gram Dal(Chana Dal) | processed | NON_CROP_MARKET_PRICES |
| Black Gram Dal(Urd Dal) | processed | NON_CROP_MARKET_PRICES |
| Fish | fishery | NON_CROP_MARKET_PRICES |
| Ghee | livestock_product | NON_CROP_MARKET_PRICES |
| Gur(Jaggery) | processed | NON_CROP_MARKET_PRICES |
| Jaggery | processed | NON_CROP_MARKET_PRICES |
| Red gram split/Arhar dal/Tur dal | processed | NON_CROP_MARKET_PRICES |
| Rice | processed | NON_CROP_MARKET_PRICES |
| Wood | forest_product | NON_CROP_MARKET_PRICES |

All 60 crops have `profile_status: MISSING` (no reviewed cultivation cycle, cost, yield or unit profile yet), so crop-specific features report them as unsupported until profiles are reviewed.
