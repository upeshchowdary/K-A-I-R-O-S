"""National coverage registries (pan-India, configuration-driven).

`IN-states.yaml` (generated from LGD and ISO 3166-2) lists every state and union territory.
`IN-sources.yaml` (reviewed) says which sources are configured for which state and where each
state's reviewed reference files are. Schedules, reports and capability endpoints read these, so
adding a state is a data change. A state without an entry is reported as NOT_CONFIGURED, never
silently skipped.
"""

from datetime import date
from pathlib import Path
from typing import Literal

import yaml
from pydantic import Field, model_validator

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import StrictModel

StateId = str
_STATE = r"^IN-[A-Z]{2}$"


class State(StrictModel):
    state_id: str = Field(pattern=_STATE)
    lgd_code: int = Field(gt=0)
    name: NonEmpty
    kind: Literal["STATE", "UT"]


class MarketPrices(StrictModel):
    provider_state_name: NonEmpty
    alias_table: Path
    market_registry: Path
    history_start: date
    closures: Path | None = None


class Locations(StrictModel):
    claims: Path
    rules: Path
    boundary_checks: Path


class StateSources(StrictModel):
    market_prices: MarketPrices | None = None
    admin_history: Path | None = None
    locations: Locations | None = None


class Coverage(StrictModel):
    country: Literal["IN"]
    states: tuple[State, ...] = Field(min_length=1)
    sources: dict[str, StateSources]

    @model_validator(mode="after")
    def known_states(self) -> "Coverage":
        ids = [s.state_id for s in self.states]
        if len(set(ids)) != len(ids) or len({s.lgd_code for s in self.states}) != len(ids):
            raise ValueError("State IDs and LGD codes must be unique")
        unknown = set(self.sources) - set(ids)
        if unknown:
            raise ValueError(f"Source configuration for unknown states: {sorted(unknown)}")
        return self

    def configured(self, source: Literal["market_prices", "locations"]) -> tuple[str, ...]:
        return tuple(sorted(k for k, v in self.sources.items() if getattr(v, source) is not None))

    def status(self) -> dict[str, dict[str, str]]:
        """Per state and source: CONFIGURED or NOT_CONFIGURED (for reports and capabilities)."""
        out = {}
        for state in self.states:
            cfg = self.sources.get(state.state_id, StateSources())
            out[state.state_id] = {
                "market_prices": "CONFIGURED" if cfg.market_prices else "NOT_CONFIGURED",
                "locations": "CONFIGURED" if cfg.locations else "NOT_CONFIGURED",
                "admin_history": "CONFIGURED" if cfg.admin_history else "NOT_CONFIGURED",
            }
        return out


def load_coverage(root: Path) -> Coverage:
    """Load both registries; every referenced file must exist (paths are repo-relative)."""
    states = yaml.safe_load((root / "data/reference/coverage/IN-states.yaml").read_text("utf-8"))
    sources = yaml.safe_load((root / "data/reference/coverage/IN-sources.yaml").read_text("utf-8"))
    if states["country"] != sources["country"]:
        raise ValueError("Coverage files describe different countries")
    coverage = Coverage.model_validate(
        {"country": states["country"], "states": tuple(states["states"]),
         "sources": sources.get("states") or {}}, strict=False,
    )  # fmt: skip
    resolved: dict[str, StateSources] = {}
    for state_id, cfg in coverage.sources.items():
        updates: dict[str, object] = {}
        if cfg.market_prices:
            mp = cfg.market_prices
            mp_updates: dict[str, object] = {
                "alias_table": root / mp.alias_table,
                "market_registry": root / mp.market_registry,
            }
            if mp.closures is not None:
                mp_updates["closures"] = root / mp.closures
            updates["market_prices"] = mp.model_copy(update=mp_updates)
        if cfg.locations:
            loc = cfg.locations
            updates["locations"] = loc.model_copy(update={
                "claims": root / loc.claims, "rules": root / loc.rules,
                "boundary_checks": root / loc.boundary_checks})  # fmt: skip
        if cfg.admin_history:
            updates["admin_history"] = root / cfg.admin_history
        fixed = cfg.model_copy(update=updates)
        for path in _paths(fixed):
            if not path.is_file():
                raise ValueError(f"{state_id}: missing reference file {path.name}")
        resolved[state_id] = fixed
    return coverage.model_copy(update={"sources": resolved})


def _paths(cfg: StateSources) -> list[Path]:
    paths: list[Path] = []
    if cfg.market_prices:
        paths += [cfg.market_prices.alias_table, cfg.market_prices.market_registry]
        if cfg.market_prices.closures is not None:
            paths.append(cfg.market_prices.closures)
    if cfg.locations:
        paths += [cfg.locations.claims, cfg.locations.rules, cfg.locations.boundary_checks]
    if cfg.admin_history:
        paths.append(cfg.admin_history)
    return paths
