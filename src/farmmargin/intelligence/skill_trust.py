"""Fingerprint-bound human approval of production skills (procedure approval only).

An approval is a signed record kept apart from the skill (`.agents/skill-approvals/<name>.json`).
It binds the reviewer's Ed25519 key to:
- the skill's normalised content (LF line endings, no BOM, so a checkout setting cannot stale it),
- explicit safety dependencies: the registry spec of every declared tool, the source of every test
  mapped to an invariant (from its first decorator to its last line), reviewed data files named in
  the invariant map, the skill's own map entry, and the content of every skill it requires,
- test evidence produced against exactly those fingerprints.

Any change to one of them makes the record stale. Verification fails closed and never repairs.

What this does NOT prove, stated plainly:
- Only a key holder can sign. The reviewers file (`.agents/skill-reviewers.yaml`) holding public
  keys is itself a repository file: adding a key there must be reviewed by the owner. An agent
  with write access could add its own key; review of that file is the control, not this code.
- Helpers and fixtures a mapped test calls are not hashed; only the test function itself.
- Approval is procedure approval. Runtime activation and service readiness are separate
  (`skill_runtime`).
"""

from __future__ import annotations

import ast
import base64
import hashlib
import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import StrEnum
from pathlib import Path
from typing import Any

import yaml
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.intelligence.mcp.registry import SPECS, ToolSpec

AGENTS_DIR = Path(".agents")
INVARIANT_MAP = AGENTS_DIR / "skill-invariants.yaml"
REVIEWERS_FILE = AGENTS_DIR / "skill-reviewers.yaml"
APPROVALS_DIR = AGENTS_DIR / "skill-approvals"
SCHEMA_VERSION = "1"

INVARIANT_ID_RE = re.compile(r"^[A-Z]{2,4}-\d{2}$")
_NODE_RE = re.compile(r"^(tests/[A-Za-z0-9_./-]+\.py)::([A-Za-z_]\w*)(?:::([A-Za-z_]\w*))?$")
_HEX64 = re.compile(r"^[0-9a-f]{64}$")


def normalise(text: str) -> str:
    return text.replace("\r\n", "\n").removeprefix("﻿")


def sha256_text(text: str) -> str:
    return hashlib.sha256(normalise(text).encode("utf-8")).hexdigest()


# ---- invariant map ------------------------------------------------------------------------------
class InvariantStatus(StrEnum):
    ENFORCED = "enforced"  # at least one automated test exercises the enforcing code
    BLOCKED = "blocked"  # enforcement does not exist yet (data or service missing)


@dataclass(frozen=True)
class Invariant:
    inv_id: str
    safety_critical: bool
    status: InvariantStatus
    tests: tuple[str, ...]
    blocked_reason: str = ""


@dataclass(frozen=True)
class SkillMap:
    skill: str
    prefix: str
    invariants: tuple[Invariant, ...]
    requires: tuple[str, ...] = ()
    safety_data: tuple[str, ...] = ()
    raw: Mapping[str, Any] = field(default_factory=dict, compare=False)

    @property
    def blocked_critical(self) -> tuple[str, ...]:
        return tuple(
            i.inv_id
            for i in self.invariants
            if i.safety_critical and i.status is InvariantStatus.BLOCKED
        )


class MapError(ValueError):
    pass


def _str_tuple(value: object, what: str) -> tuple[str, ...]:
    if value is None:
        return ()
    if not isinstance(value, list) or not all(isinstance(v, str) and v for v in value):
        raise MapError(f"{what} must be a list of non-empty strings")
    return tuple(value)


def load_invariant_map(repo_root: Path) -> dict[str, SkillMap]:
    raw = yaml.safe_load(normalise((repo_root / INVARIANT_MAP).read_text("utf-8")))
    if not isinstance(raw, dict) or raw.get("schema_version") != SCHEMA_VERSION:
        raise MapError("invariant map must have schema_version '1'")
    skills = raw.get("skills")
    if not isinstance(skills, dict):
        raise MapError("invariant map needs a `skills` mapping")
    out: dict[str, SkillMap] = {}
    prefixes: set[str] = set()
    for name, entry in skills.items():
        if not isinstance(entry, dict) or set(entry) - {
            "prefix", "invariants", "requires", "safety_data"
        }:  # fmt: skip
            raise MapError(f"{name}: unknown or malformed keys")
        prefix = entry.get("prefix")
        if not isinstance(prefix, str) or not re.fullmatch(r"[A-Z]{2,4}", prefix):
            raise MapError(f"{name}: prefix must be 2-4 capitals")
        if prefix in prefixes:
            raise MapError(f"{name}: duplicate prefix {prefix}")
        prefixes.add(prefix)
        invs = []
        for inv_id, spec in (entry.get("invariants") or {}).items():
            if not INVARIANT_ID_RE.fullmatch(str(inv_id)) or not str(inv_id).startswith(
                prefix + "-"
            ):
                raise MapError(f"{name}: bad invariant id {inv_id!r}")
            if not isinstance(spec, dict) or set(spec) - {
                "tests", "safety_critical", "status", "blocked_reason"
            }:  # fmt: skip
                raise MapError(f"{name}/{inv_id}: malformed entry")
            status = InvariantStatus(spec.get("status", "enforced"))
            tests = _str_tuple(spec.get("tests"), f"{name}/{inv_id}.tests")
            critical = spec.get("safety_critical", True)
            if not isinstance(critical, bool):
                raise MapError(f"{name}/{inv_id}: safety_critical must be true or false")
            reason = spec.get("blocked_reason", "")
            if status is InvariantStatus.ENFORCED and not tests:
                raise MapError(f"{name}/{inv_id}: an enforced invariant needs a test")
            if status is InvariantStatus.BLOCKED and (tests or not reason):
                raise MapError(f"{name}/{inv_id}: blocked means no test yet and a reason")
            invs.append(Invariant(str(inv_id), critical, status, tests, str(reason)))
        if not invs:
            raise MapError(f"{name}: no invariants")
        out[name] = SkillMap(
            name,
            prefix,
            tuple(invs),
            _str_tuple(entry.get("requires"), f"{name}.requires"),
            _str_tuple(entry.get("safety_data"), f"{name}.safety_data"),
            entry,
        )
    for sm in out.values():
        for dep in sm.requires:
            if dep not in out or dep == sm.skill:
                raise MapError(f"{sm.skill}: requires unknown skill {dep}")
    return out


def invariant_ids_in_skill(text: str) -> tuple[str, ...]:
    """IDs written as `[XX-NN]` at the start of a bullet in the Invariants section."""
    body = normalise(text)
    m = re.search(r"^## Invariants\n(.*?)(?=^## )", body, re.M | re.S)
    if m is None:
        return ()
    return tuple(re.findall(r"^- \[([A-Z]{2,4}-\d{2})\]", m.group(1), re.M))


# ---- dependency fingerprints --------------------------------------------------------------------
def mapped_test_source(repo_root: Path, node_id: str) -> str | None:
    """Source of one test function, from its first decorator line to its end; None if absent."""
    m = _NODE_RE.fullmatch(node_id)
    if m is None:
        return None
    path = repo_root / m.group(1)
    if not path.is_file():
        return None
    src = normalise(path.read_text("utf-8"))
    tree = ast.parse(src)
    scope: Sequence[ast.stmt] = tree.body
    names = [m.group(2)] + ([m.group(3)] if m.group(3) else [])
    node: ast.AST | None = None
    for i, name in enumerate(names):
        found = None
        for stmt in scope:
            last = i == len(names) - 1
            kinds = (ast.FunctionDef, ast.AsyncFunctionDef) if last else (ast.ClassDef,)
            if isinstance(stmt, kinds) and stmt.name == name:
                found = stmt
        if found is None:
            return None
        node = found
        scope = getattr(found, "body", [])
    assert isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
    start = min([node.lineno, *(d.lineno for d in node.decorator_list)])
    lines = src.splitlines()[start - 1 : node.end_lineno]
    return "\n".join(lines)


def _spec_payload(spec: ToolSpec) -> dict[str, object]:
    return {
        "name": spec.name,
        "namespace": spec.namespace,
        "scope": spec.scope,
        "kind": spec.kind.value,
        "args": [
            {
                "name": a.name,
                "type": str(a.type),
                "required": a.required,
                "choices": list(a.choices),
                "low": a.low,
                "high": a.high,
            }
            for a in spec.args
        ],
        "deadline_s": repr(spec.deadline_s),
        "max_output_bytes": spec.max_output_bytes,
        "untrusted_output": spec.untrusted_output,
        "model_visible": spec.model_visible,
    }


class DependencyError(ValueError):
    pass


def dependency_fingerprints(
    repo_root: Path,
    skill_name: str,
    tools: Sequence[str],
    smap: Mapping[str, SkillMap],
    specs: Mapping[str, ToolSpec] = SPECS,
) -> dict[str, str]:
    """Every explicit safety dependency of one skill, name -> sha256. Raises on a missing one."""
    sm = smap.get(skill_name)
    if sm is None:
        raise DependencyError(f"{skill_name}: not in the invariant map")
    deps: dict[str, str] = {"invariant_map": canonical_hash(_jsonable(sm.raw))}
    for tool in tools:
        if tool not in specs:
            raise DependencyError(f"{skill_name}: unknown tool {tool}")
        deps[f"tool:{tool}"] = canonical_hash(_spec_payload(specs[tool]))
    for inv in sm.invariants:
        for node in inv.tests:
            src = mapped_test_source(repo_root, node)
            if src is None:
                raise DependencyError(f"{skill_name}/{inv.inv_id}: test {node} not found")
            deps[f"test:{node}"] = sha256_text(src)
    for rel in sm.safety_data:
        path = repo_root / rel
        if not path.is_file():
            raise DependencyError(f"{skill_name}: safety data {rel} missing")
        deps[f"data:{rel}"] = sha256_text(path.read_text("utf-8"))
    for dep in sm.requires:
        path = repo_root / AGENTS_DIR / "skills" / dep / "SKILL.md"
        deps[f"skill:{dep}"] = sha256_text(path.read_text("utf-8"))
    return deps


def _jsonable(value: object) -> object:
    if isinstance(value, Mapping):
        return {str(k): _jsonable(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_jsonable(v) for v in value]
    if isinstance(value, bool | int | str) or value is None:
        return value
    return str(value)


def review_fingerprint(content_sha256: str, deps: Mapping[str, str]) -> str:
    """The single value a human signs: content plus every dependency."""
    return canonical_hash({"content": content_sha256, "dependencies": dict(deps)})


# ---- reviewers and records ----------------------------------------------------------------------
@dataclass(frozen=True)
class Reviewer:
    reviewer_id: str
    kind: str
    public_key: bytes

    @property
    def key_id(self) -> str:
        return hashlib.sha256(self.public_key).hexdigest()


def load_reviewers(repo_root: Path) -> dict[str, Reviewer]:
    path = repo_root / REVIEWERS_FILE
    if not path.is_file():
        return {}
    raw = yaml.safe_load(normalise(path.read_text("utf-8"))) or {}
    out: dict[str, Reviewer] = {}
    for entry in raw.get("reviewers") or []:
        if not isinstance(entry, dict) or set(entry) != {"id", "kind", "public_key"}:
            continue  # malformed entries are ignored: they cannot verify anything
        try:
            key = base64.b64decode(str(entry["public_key"]), validate=True)
        except ValueError:
            continue
        if len(key) != 32:
            continue
        rv = Reviewer(str(entry["id"]), str(entry["kind"]), key)
        out[rv.key_id] = rv
    return out


class ApprovalStatus(StrEnum):
    APPROVED = "APPROVED"
    MISSING = "MISSING"
    MALFORMED = "MALFORMED"
    UNKNOWN_REVIEWER = "UNKNOWN_REVIEWER"
    NOT_HUMAN = "NOT_HUMAN"
    BAD_SIGNATURE = "BAD_SIGNATURE"
    WRONG_SKILL = "WRONG_SKILL"
    VERSION_CHANGED = "VERSION_CHANGED"
    CONTENT_CHANGED = "CONTENT_CHANGED"
    DEPENDENCY_CHANGED = "DEPENDENCY_CHANGED"
    EVIDENCE_STALE = "EVIDENCE_STALE"
    EVIDENCE_NOT_PASSING = "EVIDENCE_NOT_PASSING"
    BLOCKED_INVARIANT = "BLOCKED_INVARIANT"
    SCOPE_INVALID = "SCOPE_INVALID"
    FUTURE_DATED = "FUTURE_DATED"


RECORD_KEYS = frozenset({
    "schema_version", "skill", "skill_version", "content_sha256", "dependencies",
    "review_fingerprint", "scope", "approver", "approved_at", "test_evidence", "signature",
})  # fmt: skip


def signed_payload(record: Mapping[str, Any]) -> bytes:
    body = {k: v for k, v in record.items() if k != "signature"}
    return canonical_json(body).encode("utf-8")


@dataclass(frozen=True)
class Verdict:
    status: ApprovalStatus
    detail: str = ""
    locales: tuple[str, ...] = ()
    reviewer_id: str = ""

    @property
    def approved(self) -> bool:
        return self.status is ApprovalStatus.APPROVED


def verify_record(
    record: object,
    *,
    skill_name: str,
    skill_version: str,
    content_sha256: str,
    deps: Mapping[str, str],
    smap: SkillMap,
    reviewers: Mapping[str, Reviewer],
    now: datetime,
) -> Verdict:
    """Fail closed: the first problem found decides; nothing is repaired or defaulted."""
    S = ApprovalStatus
    if record is None:
        return Verdict(S.MISSING)
    if not isinstance(record, dict) or set(record) != RECORD_KEYS:
        return Verdict(S.MALFORMED, "keys")
    approver = record.get("approver")
    if not isinstance(approver, dict) or set(approver) != {"id", "key_id"}:
        return Verdict(S.MALFORMED, "approver")
    reviewer = reviewers.get(str(approver.get("key_id")))
    if reviewer is None or reviewer.reviewer_id != approver.get("id"):
        return Verdict(S.UNKNOWN_REVIEWER)
    if reviewer.kind != "human":
        return Verdict(S.NOT_HUMAN)
    try:
        sig = base64.b64decode(str(record["signature"]), validate=True)
        Ed25519PublicKey.from_public_bytes(reviewer.public_key).verify(sig, signed_payload(record))
    except (ValueError, InvalidSignature):
        return Verdict(S.BAD_SIGNATURE)
    if record["schema_version"] != SCHEMA_VERSION or record["skill"] != skill_name:
        return Verdict(S.WRONG_SKILL)
    if record["skill_version"] != skill_version:
        return Verdict(S.VERSION_CHANGED)
    if record["content_sha256"] != content_sha256:
        return Verdict(S.CONTENT_CHANGED)
    if record["dependencies"] != dict(deps):
        changed = sorted(
            set(deps) ^ set(record["dependencies"] or {})
            | {k for k in deps if (record["dependencies"] or {}).get(k) != deps[k]}
        )
        return Verdict(S.DEPENDENCY_CHANGED, ",".join(changed)[:300])
    current = review_fingerprint(content_sha256, deps)
    if record["review_fingerprint"] != current:
        return Verdict(S.DEPENDENCY_CHANGED, "review_fingerprint")
    ev = record["test_evidence"]
    if not isinstance(ev, dict) or ev.get("review_fingerprint") != current:
        return Verdict(S.EVIDENCE_STALE)
    if smap.blocked_critical:
        return Verdict(S.BLOCKED_INVARIANT, ",".join(smap.blocked_critical))
    outcomes = ev.get("outcomes")
    required = {t for i in smap.invariants for t in i.tests}
    if (
        not isinstance(outcomes, dict)
        or set(outcomes) != required
        or any(v != "passed" for v in outcomes.values())
    ):
        return Verdict(S.EVIDENCE_NOT_PASSING)
    scope = record["scope"]
    locales = scope.get("locales", []) if isinstance(scope, dict) else None
    if (
        not isinstance(scope, dict)
        or scope.get("procedure") is not True
        or set(scope) - {"procedure", "locales"}
        or not isinstance(locales, list)
        or not all(isinstance(x, str) and re.fullmatch(r"[a-z]{2}", x) for x in locales)
    ):
        return Verdict(S.SCOPE_INVALID)
    try:
        at = datetime.fromisoformat(str(record["approved_at"]).replace("Z", "+00:00"))
    except ValueError:
        return Verdict(S.MALFORMED, "approved_at")
    if at.tzinfo is None or at.astimezone(UTC) > now.astimezone(UTC):
        return Verdict(S.FUTURE_DATED)
    return Verdict(S.APPROVED, locales=tuple(locales), reviewer_id=reviewer.reviewer_id)


def read_record(repo_root: Path, skill_name: str) -> object:
    path = repo_root / APPROVALS_DIR / f"{skill_name}.json"
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text("utf-8"))
    except (OSError, ValueError):
        return {"malformed": True}


def is_hex64(value: object) -> bool:
    return isinstance(value, str) and bool(_HEX64.fullmatch(value))


def build_record(
    *,
    skill_name: str,
    skill_version: str,
    content_sha256: str,
    deps: Mapping[str, str],
    reviewer_id: str,
    public_key: bytes,
    approved_at: datetime,
    evidence: Mapping[str, Any],
    locales: Sequence[str] = (),
) -> dict[str, Any]:
    """Unsigned approval record; `sign_record` adds the signature. Used by the owner CLI only."""
    review = review_fingerprint(content_sha256, deps)
    return {
        "schema_version": SCHEMA_VERSION,
        "skill": skill_name,
        "skill_version": skill_version,
        "content_sha256": content_sha256,
        "dependencies": dict(deps),
        "review_fingerprint": review,
        "scope": {"procedure": True, "locales": sorted(set(locales))},
        "approver": {"id": reviewer_id, "key_id": hashlib.sha256(public_key).hexdigest()},
        "approved_at": approved_at.astimezone(UTC).replace(microsecond=0).isoformat()
        .replace("+00:00", "Z"),
        "test_evidence": {"review_fingerprint": evidence.get("review_fingerprint"),
                          "outcomes": dict(evidence.get("outcomes") or {}),
                          "counts": dict(evidence.get("counts") or {})},
    }  # fmt: skip


def sign_record(record: dict[str, Any], private_key: Any) -> dict[str, Any]:
    """`private_key` is an Ed25519PrivateKey held by the human reviewer, never by an agent."""
    signed = dict(record)
    signed["signature"] = base64.b64encode(private_key.sign(signed_payload(record))).decode()
    return signed
