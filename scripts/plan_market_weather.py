"""Review market coordinate claims and plan one month of NASA POWER partitions offline."""

import argparse
from datetime import date
from pathlib import Path

from farmmargin.application.weather_plan import load_grid, plan, resolve_claims

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "claims", type=Path, help="UTF-8 JSONL, one market and its source claims per line"
    )
    parser.add_argument("--month", required=True, help="YYYY-MM")
    parser.add_argument("--version", required=True)
    parser.add_argument("--tolerance-m", required=True, type=int)
    args = parser.parse_args()
    try:
        grid = load_grid(ROOT / "data/reference/grids/nasa_power_meteorology.yaml")
        month = date.fromisoformat(args.month + "-01")
        result = plan(resolve_claims(args.claims, args.tolerance_m), grid, [(month, args.version)])
    except (OSError, ValueError) as exc:
        parser.exit(2, f"Market request plan rejected ({type(exc).__name__}).\n")
    print(result.model_dump_json())


if __name__ == "__main__":
    main()
