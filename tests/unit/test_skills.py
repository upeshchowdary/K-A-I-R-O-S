"""Unit tests validating all 25 development skills, metadata, INDEX.md, and collisions."""

from __future__ import annotations

from pathlib import Path

import pytest
import yaml

EXPECTED_DEV_SKILLS = frozenset(
    {
        "backend-architecture",
        "plan-task",
        "test-driven-development",
        "systematic-debugging",
        "verification-before-completion",
        "context-engineering",
        "token-optimization",
        "session-handoff",
        "mcp-security",
        "dependency-auditing",
        "data-validation",
        "prediction-validation",
        "image-processing-validation",
        "geospatial-optimization",
        "financial-correctness",
        "agricultural-safety",
        "model-inference-optimization",
        "performance-profiling",
        "rust-python-integration",
        "async-programming",
        "database-optimization",
        "cache-management",
        "agent-evaluation",
        "regression-testing",
        "documentation",
    }
)

# Third-party design skills, kept as their authors wrote them: named here so that an unknown folder still fails.
EXTERNAL_DESIGN_SKILLS = frozenset(
    {
        "a11y-review",
        "animate",
        "animation-performance",
        "design-engineer",
        "design-taste-frontend",
        "emil-design-eng",
        "find-animation-opportunities",
        "gsap-core",
        "gsap-frameworks",
        "gsap-performance",
        "gsap-plugins",
        "gsap-react",
        "gsap-scrolltrigger",
        "gsap-timeline",
        "gsap-utils",
        "impeccable",
        "improve-animations",
        "react-best-practices",
        "review-animations",
        "ui-ux-pro-max",
        "web-design-guidelines",
    }
)

REQUIRED_SECTIONS = (
    "## Purpose & Activation",
    "## Required Inputs",
    "## Procedure",
    "## Permitted Development Tools",
    "## Output & Evidence Contract",
    "## Invariants",
    "## Abort & Escalation",
    "## Activation Examples",
)


def _parse_frontmatter(text: str) -> dict[str, object]:
    assert text.startswith("---\n"), "SKILL.md must start with YAML frontmatter"
    _, fm_raw, _ = text.split("---\n", 2)
    loaded = yaml.safe_load(fm_raw)
    assert isinstance(loaded, dict)
    return loaded


@pytest.mark.unit
def test_all_25_dev_skills_exist_with_valid_frontmatter_and_sections(repo_root: Path) -> None:
    skills_dir = repo_root / ".agents" / "skills"
    found_dirs = {p.name for p in skills_dir.iterdir() if p.is_dir()}
    assert found_dirs == EXPECTED_DEV_SKILLS | EXTERNAL_DESIGN_SKILLS

    seen_names: set[str] = set()
    for skill_name in sorted(EXPECTED_DEV_SKILLS):
        skill_file = skills_dir / skill_name / "SKILL.md"
        assert skill_file.exists(), f"Missing {skill_file}"
        text = skill_file.read_text(encoding="utf-8")
        fm = _parse_frontmatter(text)
        assert fm.get("name") == skill_name
        assert skill_name not in seen_names
        seen_names.add(skill_name)
        assert isinstance(fm.get("description"), str) and len(str(fm["description"])) >= 20
        assert fm.get("review_status") == "UNREVIEWED_LOCAL_DRAFT"
        assert fm.get("scope") == "development"

        for heading in REQUIRED_SECTIONS:
            assert heading in text, f"{skill_name} missing section {heading}"
        assert "**Positive:**" in text and "**Negative:**" in text


@pytest.mark.unit
def test_skills_index_lists_all_skills_and_collision_matrix(repo_root: Path) -> None:
    index_text = (repo_root / ".agents" / "skills" / "INDEX.md").read_text(encoding="utf-8")
    for skill_name in sorted(EXPECTED_DEV_SKILLS):
        assert f"`{skill_name}`" in index_text, f"INDEX.md missing skill {skill_name}"
    assert "## 2. Deliberate Collision & Disambiguation Rules" in index_text
    assert "database-optimization" in index_text and "performance-profiling" in index_text
    assert "prediction-validation" in index_text and "agent-evaluation" in index_text
