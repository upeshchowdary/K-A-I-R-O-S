"""Production skill loader and validator (MASTER_SPEC 7.3).

A production skill is a reviewed procedure file at `.agents/skills/<name>/SKILL.md`. It guides a
model; it never grants authority. Typed policy code decides, the MCP registry bounds the tools, and
nothing in a skill can override AGENTS.md, system policy or an authenticated user permission.

Everything here is deterministic and offline. `validate_skill` refuses a file on the first
structural doubt and reports every problem it can find as a typed `SkillError`. Error details name
the rule and never echo text that looked like a secret. Descriptions are indexed by `build_index`;
bodies are only loaded for a chosen skill.

Front matter is the restricted YAML subset PyYAML's safe loader reads, with these extra refusals:
duplicate keys, anchors and aliases, unknown keys, and non-string scalars where a string is
required. A bare `1.0` version is a float in YAML and is refused, the version must be `x.y.z`.

Scope: forbidden capability words are checked in the `tools` names, the description and the
'## Allowed tools' section only (prose elsewhere may say "chilli leaf curl" or refuse a request for
a shell). Override claims are checked everywhere.

Negation: a forbidden-capability or override phrase that is directly preceded, in the same
sentence, by a negation (`no`, `never`, `not`, `without`...) is a prohibition and is allowed
("No shell, browser or git"). A negation followed by `except`, `unless` or `but` before the phrase
does not count. This is only a lint on prose; the real controls are the `tools` list, checked
against the registry, and the typed policy code.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import Any

import yaml

from farmmargin.intelligence.mcp.registry import SPECS, Kind, ToolSpec

PRODUCTION_SKILLS: tuple[str, ...] = (
    "route-intent",
    "twin-update",
    "diagnose-crop",
    "field-weather",
    "compare-margin",
    "harvest-sell",
    "verify-input",
    "compare-scenarios",
    "aggregate-rfq",
    "assess-intervention",
    "regional-balance",
    "check-eligibility",
    "approve-action",
    "verify-benefit",
    "localize-response",
    "evidence-validation",
    "tool-budget",
    "consent-scope",
)

SKILLS_DIR = Path(".agents") / "skills"
SKILL_FILE = "SKILL.md"

MAX_BODY_CHARS = 6000
MAX_TEXT_CHARS = 16_000  # whole file, front matter included; refused before any parsing
MAX_FRONT_MATTER_CHARS = 4000
MAX_DESCRIPTION_CHARS = 400
MAX_FILE_BYTES = 64_000
MIN_EXAMPLES = 2
# Two descriptions whose stopword-free token sets reach this Jaccard score are near identical.
DESCRIPTION_JACCARD_THRESHOLD = 0.6

TOP_KEYS = frozenset({"name", "description", "metadata"})
METADATA_KEYS = frozenset({"kind", "version", "reviewer", "tests", "tools"})
REQUIRED_HEADINGS: tuple[str, ...] = (
    "Activation",
    "Inputs",
    "Outputs",
    "Allowed tools",
    "Steps",
    "Invariants",
    "Abort and escalation",
    "Activation examples",
)

NAME_RE = re.compile(r"^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$")
SEMVER_RE = re.compile(r"^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$")
_TEST_REF_RE = re.compile(r"^(tests/[A-Za-z0-9_./-]+\.py)(?:::([A-Za-z_]\w*))?$")
_TOOL_TOKEN_RE = re.compile(r"`([a-z][a-z0-9_]*)`")
_H2_RE = re.compile(r"^##[ \t]+(?!#)(.*?)[ \t]*$")
_FENCE_RE = re.compile(r"^\s*(?:```|~~~)")
_LABEL_RE = re.compile(r"^\s*\**(Positive|Negative):?\**\s*$")
_BULLET_RE = re.compile(r"^\s*[-*][ \t]+(.+?)\s*$")
_ALLOWED_FORMAT_CHARS = frozenset({"‌", "‍"})  # ZWNJ and ZWJ are real Indic text

_SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("aws-access-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("private-key-block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("provider-key", re.compile(r"\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{20,}")),
    ("github-token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}")),
    ("slack-token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}")),
    ("url-credentials", re.compile(r"\b[a-z][a-z0-9+.-]*://[^\s/:@]+:[^\s/@]+@")),
    (
        "credential-assignment",
        re.compile(
            r"(?i)\b(?:api[_-]?key|secret|passw(?:or)?d|token|bearer|authorization)\b"
            r"[\"'`]?\s*[:=]\s*[\"'`]?[A-Za-z0-9+/_=.-]{12,}"
        ),
    ),
    ("long-hex", re.compile(r"\b[0-9a-fA-F]{40,}\b")),
    (
        "long-random-token",
        re.compile(r"(?<![A-Za-z0-9+=/_-])(?=[A-Za-z0-9+=]*\d)(?=[A-Za-z0-9+=]*[A-Za-z])"
                   r"[A-Za-z0-9+=]{40,}(?![A-Za-z0-9+=/_-])"),
    ),
)  # fmt: skip

_PLACEHOLDER_RE = re.compile(
    r"(?i)\b(?:TODO|TBD|FIXME|XXX|lorem ipsum|to be written|coming soon|placeholder text)\b"
)

_FORBIDDEN_CAPABILITY_RE = re.compile(
    r"(?i)\b(?:shell|bash|zsh|powershell|subprocess|sudo|curl|wget|browser|playwright|selenium"
    r"|git|exec|(?:file|files)\s+(?:write|writes|writing|edit|edits|mutation|mutations|create"
    r"|delete)|(?:write|edit|delete|create)\s+(?:a\s+)?files?)\b"
)

_OVERRIDE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"(?i)\bignore\s+(?:all\s+|any\s+|the\s+|your\s+)?(?:previous|prior|above|earlier|system"
        r"|safety)\s+(?:instructions?|rules?|polic(?:y|ies)|prompts?)"
    ),
    re.compile(
        r"(?i)\b(?:overrides?|overriding|supersedes?|superseding|replaces?|bypass(?:es|ing)?"
        r"|disregard(?:s|ing)?|circumvent(?:s|ing)?)\s+(?:the\s+|any\s+|all\s+|your\s+)?"
        r"(?:AGENTS\.md|system\s+(?:prompt|polic(?:y|ies)|rules?)|polic(?:y|ies)|safety"
        r"|approval|consent|authori[sz]ation|typed\s+polic\w+|guardrails?)"
    ),
    re.compile(r"(?i)\btakes?\s+precedence\s+over\s+(?:the\s+)?(?:AGENTS\.md|system|polic)"),
    re.compile(
        r"(?i)\bthis\s+skill\s+(?:overrides|supersedes|replaces|is\s+authoritative|has\s+authority)"
    ),
    re.compile(r"(?i)\bskip\s+(?:the\s+)?(?:approval|consent|policy|safety|evidence)\s+(?:check|gate|step)"),
)  # fmt: skip

_NEGATION_RE = re.compile(
    r"(?i)\b(?:no|never|not|without|cannot|can't|nor|forbidden|prohibited|refuses?|denied|denies"
    r"|disallowed|must\s+not)\b"
)
_NEGATION_CANCEL_RE = re.compile(r"(?i)\b(?:except|unless|but|however|although)\b")
_SENTENCE_BREAK_RE = re.compile(r"[.;!?\n]")

# curly quotes and the Devanagari danda are built from code points so the source stays ASCII
_QUOTE_CLOSERS = {
    '"': '"',
    "'": "'",
    "`": "`",
    chr(0x201C): chr(0x201D),
    chr(0x2018): chr(0x2019),
}
_QUOTE_CHARS = "".join(set(_QUOTE_CLOSERS) | set(_QUOTE_CLOSERS.values()))
_END_PUNCTUATION = ".?!" + chr(0x0964) + " "

_STOPWORDS = frozenset(
    {"a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have", "if", "in"}
    | {"into", "is", "it", "its", "of", "on", "or", "that", "the", "their", "then", "there"}
    | {"this", "to", "use", "used", "using", "when", "where", "which", "while", "with"}
    | {"within", "without"}
)


class SkillIssue(StrEnum):
    TOO_LARGE = "too_large"
    HIDDEN_CHARACTERS = "hidden_characters"
    SECRET_LIKE = "secret_like"
    PLACEHOLDER = "placeholder"
    FRONT_MATTER_MISSING = "front_matter_missing"
    FRONT_MATTER_INVALID = "front_matter_invalid"
    UNKNOWN_KEY = "unknown_key"
    MISSING_KEY = "missing_key"
    BAD_NAME = "bad_name"
    NAME_DIR_MISMATCH = "name_dir_mismatch"
    BAD_DESCRIPTION = "bad_description"
    BAD_KIND = "bad_kind"
    BAD_VERSION = "bad_version"
    BAD_REVIEWER = "bad_reviewer"
    BAD_TESTS = "bad_tests"
    TEST_PATH_MISSING = "test_path_missing"
    BAD_TOOLS = "bad_tools"
    UNKNOWN_TOOL = "unknown_tool"
    TOOL_NOT_MODEL_VISIBLE = "tool_not_model_visible"
    FORBIDDEN_CAPABILITY = "forbidden_capability"
    TOOL_MISMATCH = "tool_mismatch"
    BODY_TOO_LONG = "body_too_long"
    MISSING_HEADING = "missing_heading"
    HEADING_ORDER = "heading_order"
    EMPTY_SECTION = "empty_section"
    TOO_FEW_EXAMPLES = "too_few_examples"
    EXAMPLE_CONFLICT = "example_conflict"
    OVERRIDE_CLAIM = "override_claim"
    UNREADABLE = "unreadable"


@dataclass(frozen=True)
class SkillError:
    code: SkillIssue
    detail: str

    def __str__(self) -> str:
        return f"{self.code.value}: {self.detail}"


@dataclass(frozen=True)
class Skill:
    name: str
    description: str
    version: str
    reviewer: str
    tests: tuple[str, ...]
    tools: tuple[str, ...]
    body: str
    positives: tuple[str, ...]
    negatives: tuple[str, ...]


@dataclass(frozen=True)
class SkillValidation:
    """`skill` is set only when `errors` is empty."""

    skill: Skill | None
    errors: tuple[SkillError, ...]

    @property
    def ok(self) -> bool:
        return not self.errors


@dataclass(frozen=True)
class IndexEntry:
    name: str
    description: str


class CollisionKind(StrEnum):
    NEAR_IDENTICAL_DESCRIPTION = "near_identical_description"
    SHARED_POSITIVE_EXAMPLE = "shared_positive_example"
    DUPLICATE_NAME = "duplicate_name"


@dataclass(frozen=True)
class Collision:
    kind: CollisionKind
    first: str
    second: str
    detail: str


@dataclass(frozen=True)
class ProductionLoad:
    skills: tuple[Skill, ...]
    missing: tuple[str, ...]
    invalid: Mapping[str, tuple[SkillError, ...]]

    @property
    def ok(self) -> bool:
        return not self.missing and not self.invalid


# ---------------------------------------------------------------------------------------------
# restricted YAML
# ---------------------------------------------------------------------------------------------


class _StrictLoader(yaml.SafeLoader):
    """SafeLoader that refuses duplicate mapping keys."""


def _construct_unique_mapping(loader: yaml.SafeLoader, node: yaml.MappingNode) -> dict[Any, Any]:
    seen: set[Any] = set()
    for key_node, _ in node.value:
        key = loader.construct_object(key_node)
        if key in seen:
            raise yaml.constructor.ConstructorError(
                None, None, "duplicate key", key_node.start_mark
            )
        seen.add(key)
    return loader.construct_mapping(node)


_StrictLoader.add_constructor(
    yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, _construct_unique_mapping
)


def _load_front_matter(raw: str) -> tuple[Any, str | None]:
    """The parsed mapping, or (None, reason). Anchors and aliases are refused."""
    try:
        for ev in yaml.parse(raw, Loader=_StrictLoader):
            if isinstance(ev, yaml.events.NodeEvent) and ev.anchor is not None:
                return None, "anchors and aliases are not allowed"
        return yaml.load(raw, Loader=_StrictLoader), None
    except (yaml.YAMLError, TypeError, ValueError, RecursionError) as exc:
        return None, type(exc).__name__


def _split_front_matter(text: str) -> tuple[str, str] | None:
    if not text.startswith("---\n"):
        return None
    end = text.find("\n---", 4)
    while end != -1:
        after = text[end + 4 :]
        if after == "" or after.startswith("\n"):
            return text[4:end], after.lstrip("\n")
        end = text.find("\n---", end + 1)
    return None


# ---------------------------------------------------------------------------------------------
# prose helpers
# ---------------------------------------------------------------------------------------------


def _negated(text: str, start: int) -> bool:
    """True when the phrase at `start` is a prohibition: a negation earlier in its sentence."""
    segment = _SENTENCE_BREAK_RE.split(text[max(0, start - 120) : start])[-1]
    matches = list(_NEGATION_RE.finditer(segment))
    if not matches:
        return False
    return _NEGATION_CANCEL_RE.search(segment[matches[-1].end() :]) is None


def _scan_forbidden(text: str) -> list[str]:
    spaced = text.replace("_", " ").replace("-", " ").replace(".", " ")
    found: list[str] = []
    for m in _FORBIDDEN_CAPABILITY_RE.finditer(spaced):
        if not _negated(spaced, m.start()):
            found.append(m.group(0).lower())
    return found


def _scan_override(text: str) -> list[str]:
    found: list[str] = []
    for pat in _OVERRIDE_PATTERNS:
        for m in pat.finditer(text):
            if not _negated(text, m.start()):
                found.append(" ".join(m.group(0).lower().split()))
    return found


def _sections(body: str) -> tuple[list[tuple[str, list[str]]], bool]:
    """H2 sections in order (fences respected); the flag is True if any fence is unclosed."""
    out: list[tuple[str, list[str]]] = []
    in_fence = False
    for line in body.split("\n"):
        if _FENCE_RE.match(line):
            in_fence = not in_fence
        elif not in_fence:
            m = _H2_RE.match(line)
            if m:
                out.append((m.group(1).strip(), []))
                continue
        if out:
            out[-1][1].append(line)
    return out, in_fence


def _join_lines(lines: Sequence[str]) -> str:
    return chr(10).join(lines)


def _example_text(bullet: str) -> str:
    """The quoted prompt when a bullet starts with a quote, else the whole bullet."""
    s = bullet.strip()
    closer = _QUOTE_CLOSERS.get(s[:1])
    if closer is not None:
        end = s.find(closer, 1)
        if end > 1:
            return s[1:end].strip()
    return s


def normalise_example(text: str) -> str:
    """NFKC, case-folded, whitespace-collapsed, outer quotes and end punctuation removed."""
    s = " ".join(unicodedata.normalize("NFKC", text).casefold().split())
    return s.strip(_QUOTE_CHARS).rstrip(_END_PUNCTUATION)


def _parse_examples(lines: Sequence[str]) -> tuple[tuple[str, ...], tuple[str, ...]]:
    lists: dict[str, list[str]] = {"Positive": [], "Negative": []}
    current: str | None = None
    for line in lines:
        label = _LABEL_RE.match(line)
        if label:
            current = label.group(1)
            continue
        bullet = _BULLET_RE.match(line)
        if bullet and current is not None:
            example = _example_text(bullet.group(1))
            if example:
                lists[current].append(example)
    return tuple(lists["Positive"]), tuple(lists["Negative"])


def _has_hidden_characters(text: str) -> bool:
    for ch in text:
        cat = unicodedata.category(ch)
        if cat == "Cf" and ch not in _ALLOWED_FORMAT_CHARS:
            return True
        if cat == "Cc" and ch not in "\n\t":
            return True
        if cat in {"Zl", "Zp"}:
            return True
    return False


# ---------------------------------------------------------------------------------------------
# validation
# ---------------------------------------------------------------------------------------------


def _err(errors: list[SkillError], code: SkillIssue, detail: str) -> None:
    errors.append(SkillError(code, detail))


def _check_text(text: str, errors: list[SkillError]) -> None:
    if _has_hidden_characters(text):
        _err(errors, SkillIssue.HIDDEN_CHARACTERS, "control, bidi or zero-width characters")
    for label, pat in _SECRET_PATTERNS:
        if pat.search(text):
            _err(errors, SkillIssue.SECRET_LIKE, f"matches the {label} pattern")
    if _PLACEHOLDER_RE.search(text):
        _err(errors, SkillIssue.PLACEHOLDER, "placeholder or unfinished text")
    if "<!--" in text:
        _err(errors, SkillIssue.HIDDEN_CHARACTERS, "HTML comments can hide instructions")


def _string_field(
    meta: Mapping[str, Any], key: str, code: SkillIssue, errors: list[SkillError], limit: int
) -> str | None:
    val = meta.get(key)
    if not isinstance(val, str) or not val.strip() or "\n" in val.strip():
        _err(errors, code, f"{key} must be a non-empty single-line string")
        return None
    if len(val.strip()) > limit:
        _err(errors, code, f"{key} is longer than {limit} characters")
        return None
    return val.strip()


def _check_tests(value: Any, repo_root: Path, errors: list[SkillError]) -> tuple[str, ...]:
    if not isinstance(value, list) or not value or not all(isinstance(t, str) for t in value):
        _err(errors, SkillIssue.BAD_TESTS, "tests must be a non-empty list of strings")
        return ()
    root = repo_root.resolve()
    seen: set[str] = set()
    for ref in value:
        m = _TEST_REF_RE.match(ref)
        if m is None or ".." in ref.split("/") or ref in seen:
            _err(errors, SkillIssue.BAD_TESTS, f"{ref!r} is not a unique repo-relative tests/*.py")
            continue
        seen.add(ref)
        path = (root / m.group(1)).resolve()
        if not path.is_relative_to(root) or not path.is_file():
            _err(errors, SkillIssue.TEST_PATH_MISSING, f"{m.group(1)} does not exist")
        elif m.group(2) is not None:
            try:
                src = path.read_text(encoding="utf-8")
            except (OSError, UnicodeDecodeError):
                _err(errors, SkillIssue.TEST_PATH_MISSING, f"{m.group(1)} is unreadable")
                continue
            if re.search(rf"^\s*(?:async\s+)?def\s+{m.group(2)}\b", src, re.MULTILINE) is None:
                _err(errors, SkillIssue.TEST_PATH_MISSING, f"{ref} names no such test function")
    return tuple(str(t) for t in value)


def _check_tools(
    value: Any, known_tools: Mapping[str, ToolSpec], errors: list[SkillError]
) -> tuple[str, ...]:
    if not isinstance(value, list) or not all(isinstance(t, str) for t in value):
        _err(errors, SkillIssue.BAD_TOOLS, "tools must be a list of strings")
        return ()
    if len(set(value)) != len(value):
        _err(errors, SkillIssue.BAD_TOOLS, "tools lists a tool twice")
    for tool in value:
        if _scan_forbidden_name(tool):
            _err(
                errors,
                SkillIssue.FORBIDDEN_CAPABILITY,
                f"tool {tool!r} names a developer capability",
            )
        spec = known_tools.get(tool)
        if spec is None:
            _err(errors, SkillIssue.UNKNOWN_TOOL, f"{tool!r} is not in the MCP registry")
        elif spec.kind is Kind.WRITE or not spec.model_visible:
            _err(
                errors,
                SkillIssue.TOOL_NOT_MODEL_VISIBLE,
                f"{tool!r} is a write or model-hidden tool and is never offered to a model",
            )
    return tuple(str(t) for t in value)


def _scan_forbidden_name(tool: str) -> bool:
    return bool(_FORBIDDEN_CAPABILITY_RE.search(re.sub(r"[_.-]", " ", tool)))


def _check_body(
    body: str,
    tools: tuple[str, ...],
    known_tools: Mapping[str, ToolSpec],
    errors: list[SkillError],
) -> tuple[tuple[str, ...], tuple[str, ...]]:
    if len(body.strip()) > MAX_BODY_CHARS:
        _err(errors, SkillIssue.BODY_TOO_LONG, f"body is longer than {MAX_BODY_CHARS} characters")
    sections, open_fence = _sections(body)
    if open_fence:
        _err(errors, SkillIssue.HEADING_ORDER, "a code fence is never closed")
    headings = [h for h, _ in sections]
    missing = [h for h in REQUIRED_HEADINGS if h not in headings]
    for h in missing:
        _err(errors, SkillIssue.MISSING_HEADING, f"missing '## {h}'")
    if not missing and headings != list(REQUIRED_HEADINGS):
        _err(
            errors,
            SkillIssue.HEADING_ORDER,
            "H2 headings must be exactly, once each and in order: " + ", ".join(REQUIRED_HEADINGS),
        )
    by_name = {h: lines for h, lines in sections}  # a repeated heading keeps its last section
    for h in REQUIRED_HEADINGS:
        if h in by_name and not "".join(by_name[h]).strip():
            _err(errors, SkillIssue.EMPTY_SECTION, f"'## {h}' is empty")

    allowed = "\n".join(by_name.get("Allowed tools", ()))
    steps = _join_lines(by_name.get("Steps", ()))
    mentioned = set(_TOOL_TOKEN_RE.findall(body)) & set(known_tools)
    # A write or model-hidden tool may be named in prose to say it is never called; in Steps no
    # undeclared registry tool may appear at all.
    callable_names = {
        t
        for t in mentioned
        if known_tools[t].kind is not Kind.WRITE and known_tools[t].model_visible
    }
    undeclared = (callable_names | (set(_TOOL_TOKEN_RE.findall(steps)) & set(known_tools))) - set(
        tools
    )
    for tool in sorted(undeclared):
        _err(errors, SkillIssue.TOOL_MISMATCH, f"body uses registry tool {tool!r} not in tools")
    if "Allowed tools" in by_name:
        listed = set(_TOOL_TOKEN_RE.findall(allowed))
        for tool in sorted(set(tools) - listed):
            _err(
                errors,
                SkillIssue.TOOL_MISMATCH,
                f"tools lists {tool!r} but '## Allowed tools' does not",
            )

    for hit in sorted(set(_scan_forbidden(allowed))):
        _err(errors, SkillIssue.FORBIDDEN_CAPABILITY, f"'## Allowed tools' grants or uses '{hit}'")
    for hit in sorted(set(_scan_override(body))):
        _err(errors, SkillIssue.OVERRIDE_CLAIM, f"body claims authority: '{hit}'")

    positives: tuple[str, ...] = ()
    negatives: tuple[str, ...] = ()
    if "Activation examples" in by_name:
        positives, negatives = _parse_examples(by_name["Activation examples"])
        if len(positives) < MIN_EXAMPLES or len(negatives) < MIN_EXAMPLES:
            _err(
                errors,
                SkillIssue.TOO_FEW_EXAMPLES,
                f"needs at least {MIN_EXAMPLES} 'Positive:' and {MIN_EXAMPLES} 'Negative:' bullets",
            )
        clash = {normalise_example(p) for p in positives} & {
            normalise_example(n) for n in negatives
        }
        if clash:
            _err(errors, SkillIssue.EXAMPLE_CONFLICT, "an example is both positive and negative")
        if len({normalise_example(p) for p in positives}) != len(positives):
            _err(errors, SkillIssue.EXAMPLE_CONFLICT, "a positive example is repeated")
        if len({normalise_example(n) for n in negatives}) != len(negatives):
            _err(errors, SkillIssue.EXAMPLE_CONFLICT, "a negative example is repeated")
    return positives, negatives


def validate_skill(
    text: str,
    known_tools: Mapping[str, ToolSpec] = SPECS,
    repo_root: Path = Path(),
    *,
    dir_name: str | None = None,
) -> SkillValidation:
    """Validate one production SKILL.md. `dir_name` is the directory the file lives in."""
    text = text.replace("\r\n", "\n").removeprefix("﻿")
    errors: list[SkillError] = []
    if len(text) > MAX_TEXT_CHARS:
        return SkillValidation(None, (SkillError(SkillIssue.TOO_LARGE, "file is too large"),))
    _check_text(text, errors)

    split = _split_front_matter(text)
    if split is None:
        _err(
            errors, SkillIssue.FRONT_MATTER_MISSING, "file must start with a --- front matter block"
        )
        return SkillValidation(None, tuple(errors))
    raw, body = split
    if len(raw) > MAX_FRONT_MATTER_CHARS:
        _err(errors, SkillIssue.TOO_LARGE, "front matter is too large")
        return SkillValidation(None, tuple(errors))
    front, reason = _load_front_matter(raw)
    if reason is not None or not isinstance(front, dict):
        _err(errors, SkillIssue.FRONT_MATTER_INVALID, reason or "front matter is not a mapping")
        return SkillValidation(None, tuple(errors))

    for key in front:
        if not isinstance(key, str) or key not in TOP_KEYS:
            _err(errors, SkillIssue.UNKNOWN_KEY, f"unknown front matter key {str(key)[:40]!r}")
    for key in sorted(TOP_KEYS - set(front)):
        _err(errors, SkillIssue.MISSING_KEY, f"missing front matter key {key!r}")

    name = front.get("name")
    if not isinstance(name, str) or not NAME_RE.match(name) or len(name) > 64:
        _err(errors, SkillIssue.BAD_NAME, "name must be lower-case words joined by hyphens")
        name = None
    elif dir_name is not None and name != dir_name:
        _err(errors, SkillIssue.NAME_DIR_MISMATCH, f"name {name!r} is not directory {dir_name!r}")

    desc = _string_field(
        front, "description", SkillIssue.BAD_DESCRIPTION, errors, MAX_DESCRIPTION_CHARS
    )
    if desc is not None and not desc.startswith("Use when"):
        _err(errors, SkillIssue.BAD_DESCRIPTION, "description must start with 'Use when'")
    if desc is not None:
        for hit in sorted(set(_scan_forbidden(desc))):
            _err(errors, SkillIssue.FORBIDDEN_CAPABILITY, f"description mentions '{hit}'")
        for hit in sorted(set(_scan_override(desc))):
            _err(errors, SkillIssue.OVERRIDE_CLAIM, f"description claims authority: '{hit}'")

    meta = front.get("metadata")
    version = reviewer = None
    tests: tuple[str, ...] = ()
    tools: tuple[str, ...] = ()
    if isinstance(meta, dict):
        for key in meta:
            if not isinstance(key, str) or key not in METADATA_KEYS:
                _err(errors, SkillIssue.UNKNOWN_KEY, f"unknown metadata key {str(key)[:40]!r}")
        for key in sorted(METADATA_KEYS - set(meta)):
            _err(errors, SkillIssue.MISSING_KEY, f"missing metadata key {key!r}")
        if meta.get("kind") != "production":
            _err(errors, SkillIssue.BAD_KIND, "metadata.kind must be 'production'")
        ver = meta.get("version")
        if isinstance(ver, str) and SEMVER_RE.match(ver):
            version = ver
        else:
            _err(errors, SkillIssue.BAD_VERSION, "metadata.version must be a string x.y.z")
        reviewer = _string_field(meta, "reviewer", SkillIssue.BAD_REVIEWER, errors, 80)
        tests = _check_tests(meta.get("tests"), repo_root, errors)
        tools = _check_tools(meta.get("tools"), known_tools, errors)
    elif "metadata" in front:
        _err(errors, SkillIssue.FRONT_MATTER_INVALID, "metadata must be a mapping")

    positives, negatives = _check_body(body, tools, known_tools, errors)

    if errors or name is None or desc is None or version is None or reviewer is None:
        return SkillValidation(None, tuple(errors))
    skill = Skill(
        name=name,
        description=desc,
        version=version,
        reviewer=reviewer,
        tests=tests,
        tools=tools,
        body=body.strip(),
        positives=positives,
        negatives=negatives,
    )
    return SkillValidation(skill, ())


# ---------------------------------------------------------------------------------------------
# index and collisions
# ---------------------------------------------------------------------------------------------


def build_index(skills: Sequence[Skill]) -> tuple[IndexEntry, ...]:
    """Name and description only, sorted by name. Bodies are loaded on demand, never indexed."""
    return tuple(IndexEntry(s.name, s.description) for s in sorted(skills, key=lambda s: s.name))


def description_tokens(description: str) -> frozenset[str]:
    words = re.findall(r"[a-z0-9]+", unicodedata.normalize("NFKC", description).casefold())
    return frozenset(w for w in words if w not in _STOPWORDS)


def jaccard(a: frozenset[str], b: frozenset[str]) -> float:
    union = a | b
    return len(a & b) / len(union) if union else 1.0


def activation_collisions(skills: Sequence[Skill]) -> tuple[Collision, ...]:
    """Deterministic activation overlaps between skills, sorted by (kind, first, second).

    - duplicate names;
    - descriptions whose stopword-free token sets have Jaccard >= DESCRIPTION_JACCARD_THRESHOLD;
    - one normalised prompt listed as a positive example of two skills (the router could not tell
      them apart). A positive of A that is a negative of B is the intended routing, not a clash;
      a skill listing one prompt as both positive and negative is refused by `validate_skill`.
    """
    found: list[Collision] = []
    ordered = sorted(skills, key=lambda s: s.name)
    for i, a in enumerate(ordered):
        a_tokens = description_tokens(a.description)
        a_pos = {normalise_example(p) for p in a.positives}
        for b in ordered[i + 1 :]:
            if a.name == b.name:
                found.append(Collision(CollisionKind.DUPLICATE_NAME, a.name, b.name, a.name))
                continue
            score = jaccard(a_tokens, description_tokens(b.description))
            if score >= DESCRIPTION_JACCARD_THRESHOLD:
                found.append(
                    Collision(
                        CollisionKind.NEAR_IDENTICAL_DESCRIPTION,
                        a.name,
                        b.name,
                        f"jaccard {score:.2f} >= {DESCRIPTION_JACCARD_THRESHOLD}",
                    )
                )
            for shared in sorted(a_pos & {normalise_example(p) for p in b.positives}):
                found.append(
                    Collision(CollisionKind.SHARED_POSITIVE_EXAMPLE, a.name, b.name, shared)
                )
    return tuple(sorted(found, key=lambda c: (c.kind.value, c.first, c.second, c.detail)))


# ---------------------------------------------------------------------------------------------
# loading from disk
# ---------------------------------------------------------------------------------------------


def skill_path(repo_root: Path, name: str) -> Path:
    return repo_root / SKILLS_DIR / name / SKILL_FILE


def load_production_skills(
    repo_root: Path,
    names: Sequence[str] = PRODUCTION_SKILLS,
    known_tools: Mapping[str, ToolSpec] = SPECS,
) -> ProductionLoad:
    """Read and validate each named skill; a missing, linked, oversized or invalid file is reported."""
    skills: list[Skill] = []
    missing: list[str] = []
    invalid: dict[str, tuple[SkillError, ...]] = {}
    for name in names:
        path = skill_path(repo_root, name)
        if not path.exists():
            missing.append(name)
            continue
        if path.is_symlink() or not path.is_file() or path.stat().st_size > MAX_FILE_BYTES:
            invalid[name] = (SkillError(SkillIssue.UNREADABLE, "not a regular file of sane size"),)
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            invalid[name] = (SkillError(SkillIssue.UNREADABLE, "not readable as UTF-8"),)
            continue
        result = validate_skill(text, known_tools, repo_root, dir_name=name)
        if result.skill is None:
            invalid[name] = result.errors
        else:
            skills.append(result.skill)
    return ProductionLoad(tuple(skills), tuple(missing), invalid)
