"""OCR draft parser policy (F03-T02, MASTER_SPEC §10.3). Provisional, uncalibrated values.

Every draft records `PARSER_POLICY_VERSION`; changing any value below needs a new version.
"""

from decimal import Decimal

PARSER_POLICY_VERSION = "ocr-draft-2026-12-09.1"

# A field read from tokens whose weakest engine confidence proxy is below this (or unknown) is never
# CONFIDENT. A proxy is not an accuracy; this only stops low or unknown proxies from looking sure.
CONFIDENCE_THRESHOLD = Decimal("0.90")

# Line arithmetic is exact: quantity x unit price, rounded half-up once to whole paise, must equal
# the printed line amount. Shops that round line amounts to the rupee show as a mismatch, which only
# asks the farmer to look (every amount is confirmed anyway). The document total may differ from
# lines + tax - discount by at most 50 paise (rounding to the nearest rupee) when no explicit
# round-off line is printed; with a round-off line the total must be exact.
LINE_TOLERANCE_PAISE = 0
TOTAL_TOLERANCE_PAISE = 50

# A printed amount above Rs 1 crore on one input receipt is treated as a likely misread.
MAX_PLAUSIBLE_PAISE = 1_000_000_000

# A receipt line or label for a catalog product is plausible between the smallest catalog pack and
# this many of the largest pack (500 g read as 500 kg of a 1 kg-pack product is far outside).
MAX_PACK_MULTIPLE = 200

# Dates: a receipt dated after the upload day (India) or more than two years before it, or a
# manufacture date after the upload day or ten years before it, is not CONFIDENT. Expiry may lie
# up to ten years after the upload day.
RECEIPT_MAX_AGE_DAYS = 730
LABEL_MAX_AGE_DAYS = 3650
LABEL_MAX_SHELF_DAYS = 3650

MAX_LINE_ITEMS = 200
