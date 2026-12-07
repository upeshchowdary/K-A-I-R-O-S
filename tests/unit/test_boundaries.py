"""District polygons: assembly from OSM relations, margins, and refusal of unreviewed names."""

from decimal import Decimal
from typing import Any

import pytest

from farmmargin.domain.boundaries import boundary_set, relation_from_full

pytestmark = pytest.mark.unit


def square(rel_id: int, name: str, west: float, south: float, size: float) -> dict[str, Any]:
    """An OSM API full document: one relation, two ways forming a closed square (synthetic)."""
    corners = [(south, west), (south, west + size), (south + size, west + size),
               (south + size, west)]  # fmt: skip
    nodes = [{"type": "node", "id": rel_id * 10 + i, "lat": a, "lon": b}
             for i, (a, b) in enumerate(corners)]  # fmt: skip
    ids = [n["id"] for n in nodes]
    ways = [{"type": "way", "id": rel_id * 10 + 5, "nodes": ids[:3]},
            {"type": "way", "id": rel_id * 10 + 6, "nodes": [ids[2], ids[3], ids[0]]}]  # fmt: skip
    rel = {"type": "relation", "id": rel_id, "tags": {"name": name},
           "members": [{"type": "way", "ref": w["id"], "role": "outer"} for w in ways]}  # fmt: skip
    return {"elements": [*nodes, *ways, rel]}


SET = boundary_set(
    [relation_from_full(square(1, "A District", 80.0, 16.0, 1.0)),
     relation_from_full(square(2, "B District", 81.0, 16.0, 1.0))],
    {"A District": "XX-YY.a", "B District": "XX-YY.b"},
    source="synthetic", licence="test-only", era="2025", data_timestamp="2026-12-07T00:00:00Z",
)  # fmt: skip


@pytest.mark.parametrize(
    ("lat", "lon", "verdict"),
    [("16.50", "80.50", "INSIDE"), ("16.50", "80.98", "NEAR_BORDER"),  # 2 km from the edge
     ("16.50", "81.50", "OUTSIDE"), ("16.50", "79.50", "OUTSIDE_STATE"),
     ("16.50", "79.99", "NEAR_BORDER")],  # 1 km outside: inconclusive, never a failure
)  # fmt: skip
def test_verdicts_respect_the_precision_margin(lat: str, lon: str, verdict: str) -> None:
    assert SET.check(Decimal(lat), Decimal(lon), "XX-YY.a", 5000) == verdict


def test_no_overlap_and_unknown_names_or_districts_are_refused() -> None:
    assert SET.overlaps() == () and SET.districts == ("XX-YY.a", "XX-YY.b")
    with pytest.raises(ValueError, match="Unreviewed"):
        boundary_set([relation_from_full(square(3, "C District", 82, 16, 1))], {},
                     source="s", licence="l", era="2025", data_timestamp="t")  # fmt: skip
    with pytest.raises(ValueError, match="No polygon"):
        SET.check(Decimal("16.5"), Decimal("80.5"), "XX-YY.c", 5000)
    broken = square(4, "D District", 80, 16, 1)
    broken["elements"] = [e for e in broken["elements"] if e.get("id") != 40]  # drop a node
    with pytest.raises(ValueError, match="incomplete way"):
        relation_from_full(broken)
