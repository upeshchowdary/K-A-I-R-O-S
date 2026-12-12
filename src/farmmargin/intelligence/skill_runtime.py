"""Runtime activation of production skills: verified once, held in memory, deny by default.

Three separate questions, reported separately:
- procedure approval: a valid, fresh, human-signed record (`skill_trust.verify_record`);
- activation: the owner listed the skill in `.agents/skill-activation.yaml`, it is approved, and
  every skill it requires is active too;
- readiness: the typed service behind it exists (a handler is registered, or the node is built in).

A skill is usable only when all three hold. The gate reads each SKILL.md exactly once, verifies
those bytes, and serves the procedure text from memory: a file changed after start-up is never
used. Skills guide a model; permissions stay in the registry, facade and A15, never in a skill.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum
from pathlib import Path

import yaml

from farmmargin.intelligence.mcp.registry import SPECS, ToolSpec
from farmmargin.intelligence.skill_trust import (
    AGENTS_DIR,
    ApprovalStatus,
    DependencyError,
    MapError,
    Verdict,
    dependency_fingerprints,
    invariant_ids_in_skill,
    load_invariant_map,
    load_reviewers,
    normalise,
    read_record,
    review_fingerprint,
    sha256_text,
    verify_record,
)
from farmmargin.intelligence.skills import (
    MAX_FILE_BYTES,
    PRODUCTION_SKILLS,
    skill_path,
    validate_skill,
)

ACTIVATION_FILE = AGENTS_DIR / "skill-activation.yaml"


class Activation(StrEnum):
    ACTIVE = "ACTIVE"
    NOT_APPROVED = "NOT_APPROVED"
    NOT_ENABLED = "NOT_ENABLED"
    REQUIRED_SKILL_INACTIVE = "REQUIRED_SKILL_INACTIVE"
    NOT_READY = "NOT_READY"
    INVALID = "INVALID"


@dataclass(frozen=True)
class SkillStatus:
    name: str
    approval: Verdict
    enabled: bool
    ready: bool
    activation: Activation
    locales: tuple[str, ...] = ()
    content_sha256: str = ""
    review_fingerprint: str = ""


@dataclass(frozen=True)
class SkillGate:
    """Immutable view used by the orchestrator. `body` is the verified text or None."""

    statuses: Mapping[str, SkillStatus] = field(default_factory=dict)
    bodies: Mapping[str, str] = field(default_factory=dict)

    def active(self, name: str, locale: str | None = None) -> bool:
        st = self.statuses.get(name)
        if st is None or st.activation is not Activation.ACTIVE:
            return False
        return locale is None or not st.locales or locale in st.locales

    def body(self, name: str) -> str | None:
        return self.bodies.get(name) if self.active(name) else None

    @classmethod
    def deny_all(cls) -> SkillGate:
        return cls()

    @classmethod
    def for_tests(cls, names: Iterable[str], locales: Mapping[str, tuple[str, ...]] | None = None
                  ) -> SkillGate:  # fmt: skip
        """Explicit permissive gate for unit tests only; production uses `load_skill_gate`."""
        loc = locales or {}
        ok = Verdict(ApprovalStatus.APPROVED)
        st = {n: SkillStatus(n, ok, True, True, Activation.ACTIVE, loc.get(n, ())) for n in names}
        return cls(st, {n: "" for n in names})


def load_activation(repo_root: Path) -> tuple[frozenset[str], str | None]:
    path = repo_root / ACTIVATION_FILE
    if not path.is_file():
        return frozenset(), None
    raw = yaml.safe_load(normalise(path.read_text("utf-8"))) or {}
    enabled = raw.get("enabled") or []
    if (
        not isinstance(raw, dict)
        or set(raw) - {"schema_version", "enabled"}
        or not isinstance(enabled, list)
    ):
        return frozenset(), "activation file malformed"
    return frozenset(str(x) for x in enabled), None


def load_skill_gate(
    repo_root: Path,
    *,
    now: datetime,
    ready: Iterable[str] = (),
    names: Iterable[str] = PRODUCTION_SKILLS,
    specs: Mapping[str, ToolSpec] = SPECS,
) -> SkillGate:
    """Verify every skill once. Any error leaves that skill (and its dependants) inactive."""
    ready_set = frozenset(ready)
    try:
        smap = load_invariant_map(repo_root)
    except (MapError, OSError, ValueError, yaml.YAMLError):
        smap = {}
    enabled, _ = load_activation(repo_root)
    reviewers = load_reviewers(repo_root)
    statuses: dict[str, SkillStatus] = {}
    bodies: dict[str, str] = {}
    for name in names:
        path = skill_path(repo_root, name)
        try:
            if path.is_symlink() or path.stat().st_size > MAX_FILE_BYTES:
                raise OSError
            text = normalise(path.read_text("utf-8"))
        except (OSError, UnicodeDecodeError):
            statuses[name] = SkillStatus(name, Verdict(ApprovalStatus.MISSING), False, False,
                                         Activation.INVALID)  # fmt: skip
            continue
        result = validate_skill(text, specs, repo_root, dir_name=name)
        sm = smap.get(name)
        if (
            result.skill is None
            or sm is None
            or set(invariant_ids_in_skill(text)) != {i.inv_id for i in sm.invariants}
        ):
            statuses[name] = SkillStatus(name, Verdict(ApprovalStatus.MALFORMED), False, False,
                                         Activation.INVALID)  # fmt: skip
            continue
        content = sha256_text(text)
        try:
            deps = dependency_fingerprints(repo_root, name, result.skill.tools, smap, specs)
        except DependencyError as exc:
            statuses[name] = SkillStatus(name, Verdict(ApprovalStatus.DEPENDENCY_CHANGED,
                                         str(exc)[:200]), False, False, Activation.INVALID)  # fmt: skip
            continue
        verdict = verify_record(
            read_record(repo_root, name),
            skill_name=name,
            skill_version=result.skill.version,
            content_sha256=content,
            deps=deps,
            smap=sm,
            reviewers=reviewers,
            now=now,
        )
        is_ready = name in ready_set
        if not verdict.approved:
            act = Activation.NOT_APPROVED
        elif name not in enabled:
            act = Activation.NOT_ENABLED
        elif not is_ready:
            act = Activation.NOT_READY
        else:
            act = Activation.ACTIVE
            bodies[name] = result.skill.body
        statuses[name] = SkillStatus(name, verdict, name in enabled, is_ready, act,
                                     verdict.locales, content, review_fingerprint(content, deps))  # fmt: skip
    # a skill is active only if every skill it requires is active (repeat to a fixed point)
    changed = True
    while changed:
        changed = False
        for name, st in list(statuses.items()):
            sm = smap.get(name)
            if (
                st.activation is Activation.ACTIVE
                and sm
                and any(
                    statuses.get(d) is None or statuses[d].activation is not Activation.ACTIVE
                    for d in sm.requires
                )
            ):
                statuses[name] = SkillStatus(st.name, st.approval, st.enabled, st.ready,
                                             Activation.REQUIRED_SKILL_INACTIVE, st.locales,
                                             st.content_sha256, st.review_fingerprint)  # fmt: skip
                bodies.pop(name, None)
                changed = True
    return SkillGate(statuses, bodies)
