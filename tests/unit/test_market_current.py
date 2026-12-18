from datetime import date

import pytest
from scripts.market_report import latest_ap_partition

from farmmargin.domain.sources.batch import ParsedTable

pytestmark = pytest.mark.unit


def test_current_export_uses_latest_actual_ap_day_with_no_future_or_other_state_rows() -> None:
    table = ParsedTable(
        columns=("State", "Arrival_Date"),
        rows=(
            ("Maharashtra", "15/12/2026"),
            ("Andhra Pradesh", "13/12/2026"),
            ("Andhra Pradesh", "16/12/2026"),
            ("Andhra Pradesh", "14/12/2026"),
        ),
    )
    day, ap = latest_ap_partition(table, date(2026, 12, 15))
    assert day == date(2026, 12, 14)
    assert ap.rows == (("Andhra Pradesh", "14/12/2026"),)


def test_current_export_without_ap_cannot_supply_an_empty_ap_report() -> None:
    table = ParsedTable(columns=("State", "Arrival_Date"), rows=(("Kerala", "15/12/2026"),))
    with pytest.raises(ValueError, match="No dated AP"):
        latest_ap_partition(table, date(2026, 12, 15))
