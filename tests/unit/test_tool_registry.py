"""Unit tests validating .agent/TOOL_REGISTRY.yaml structure and required fields."""

from __future__ import annotations

from pathlib import Path

import pytest
import yaml

REQUIRED_TOOL_FIELDS = frozenset(
    {
        "name",
        "role",
        "selection",
        "stage_use",
        "upstream_url",
        "version_or_digest",
        "license_status",
        "compatibility_status",
        "access_status",
        "verified_on",
        "evidence_path",
        "owner",
        "blocker",
    }
)


@pytest.mark.unit
def test_tool_registry_schema_and_unique_names(repo_root: Path) -> None:
    registry_path = repo_root / ".agent" / "TOOL_REGISTRY.yaml"
    data = yaml.safe_load(registry_path.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    tools = data.get("tools")
    assert isinstance(tools, list) and len(tools) >= 15

    seen_names: set[str] = set()
    for entry in tools:
        assert isinstance(entry, dict)
        missing = REQUIRED_TOOL_FIELDS - set(entry.keys())
        assert not missing, f"Tool {entry.get('name')} missing fields: {missing}"
        name = str(entry["name"]).strip()
        assert name and name not in seen_names
        seen_names.add(name)
