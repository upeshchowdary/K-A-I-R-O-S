"""Traceability validator for docs/requirements.csv.

Validates schema, unique IDs, legal §0.3 status values, source anchor syntax,
evidence/artifact presence for implemented/verified rows, parent-child summary
integrity, and foundation vs. release readiness modes.
"""

from __future__ import annotations

import argparse
import csv
import re
import sys
from pathlib import Path

EXPECTED_COLUMNS = [
    "requirement_id",
    "feature",
    "source",
    "code_path",
    "test_id",
    "evidence",
    "status",
]

LEGAL_STATUSES = frozenset(
    {
        "NOT_STARTED",
        "IN_PROGRESS",
        "IMPLEMENTED_LOCAL",
        "VERIFIED_LOCAL",
        "BLOCKED_EXTERNAL",
        "PILOT_VALIDATED",
        "RELEASE_APPROVED",
    }
)

REQUIRES_EVIDENCE = frozenset(
    {
        "IMPLEMENTED_LOCAL",
        "VERIFIED_LOCAL",
        "PILOT_VALIDATED",
        "RELEASE_APPROVED",
    }
)

VERIFIED_OR_HIGHER = frozenset(
    {
        "VERIFIED_LOCAL",
        "PILOT_VALIDATED",
        "RELEASE_APPROVED",
    }
)

SOURCE_TOKEN_RE = re.compile(r"^(MASTER_SPEC\.md#§[^\s;]+|STAGE01#§[^\s;]+)$")
CHILD_FEATURE_RE = re.compile(r"^(F\d{2})-T\d{2}$")


def _extract_local_paths(cell: str) -> list[str]:
    paths: list[str] = []
    for raw in cell.split(";"):
        token = raw.strip()
        if not token or token.startswith(("planned:", "cmd:", "note:")):
            continue
        # Strip optional ::symbol or #anchor suffix
        clean = token.split("::", 1)[0].split("#", 1)[0].strip()
        if clean and (
            "/" in clean
            or clean.endswith(
                (".py", ".md", ".yaml", ".yml", ".csv", ".json", ".toml", ".jsonl", ".sql")
            )
        ):
            paths.append(clean)
    return paths


def validate_requirements(
    csv_path: Path,
    repo_root: Path,
    mode: str = "foundation",
) -> list[str]:
    errors: list[str] = []
    if not csv_path.exists():
        return [f"Requirements file not found: {csv_path}"]

    with csv_path.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames != EXPECTED_COLUMNS:
            return [f"Invalid CSV columns: {reader.fieldnames!r}; expected {EXPECTED_COLUMNS!r}"]
        rows = list(reader)

    if not rows:
        return ["Requirements CSV contains no rows"]

    seen_ids: set[str] = set()
    rows_by_id: dict[str, dict[str, str]] = {}

    for idx, row in enumerate(rows, start=2):
        req_id = (row.get("requirement_id") or "").strip()
        feature = (row.get("feature") or "").strip()
        source = (row.get("source") or "").strip()
        code_path = (row.get("code_path") or "").strip()
        test_id = (row.get("test_id") or "").strip()
        evidence = (row.get("evidence") or "").strip()
        status = (row.get("status") or "").strip()

        if not req_id:
            errors.append(f"Row {idx}: empty requirement_id")
            continue
        if req_id in seen_ids:
            errors.append(f"Row {idx}: duplicate requirement_id {req_id!r}")
        seen_ids.add(req_id)
        rows_by_id[req_id] = row

        if not feature:
            errors.append(f"Row {idx} ({req_id}): empty feature")

        if status not in LEGAL_STATUSES:
            errors.append(f"Row {idx} ({req_id}): illegal status {status!r}")

        if not source:
            errors.append(f"Row {idx} ({req_id}): empty source")
        else:
            for src_part in source.split(";"):
                token = src_part.strip()
                if not SOURCE_TOKEN_RE.match(token):
                    errors.append(f"Row {idx} ({req_id}): invalid source format {token!r}")

        if status in REQUIRES_EVIDENCE:
            if not evidence:
                errors.append(f"Row {idx} ({req_id}): status {status} requires non-empty evidence")
            if not code_path and not test_id:
                errors.append(
                    f"Row {idx} ({req_id}): status {status} requires code_path or test_id"
                )

        # Check referenced local files exist when specified outside planned:/cmd:
        for col_name, cell_val in (("code_path", code_path), ("evidence", evidence)):
            for rel in _extract_local_paths(cell_val):
                target = repo_root / rel
                if not target.exists():
                    errors.append(
                        f"Row {idx} ({req_id}): missing referenced {col_name} artifact {rel!r}"
                    )

        if mode == "release" and status not in VERIFIED_OR_HIGHER:
            errors.append(
                f"Release mode failure on {req_id}: status is {status!r}, expected one of {sorted(VERIFIED_OR_HIGHER)}"
            )

    # Parent-child integrity: feature summary Fxx cannot be verified if any Fxx-Tyy is unverified
    feature_children: dict[str, list[dict[str, str]]] = {}
    for req_id, row in rows_by_id.items():
        match = CHILD_FEATURE_RE.match(req_id)
        if match:
            feature_children.setdefault(match.group(1), []).append(row)

    for parent_id, children in feature_children.items():
        parent = rows_by_id.get(parent_id)
        if not parent:
            continue
        parent_status = (parent.get("status") or "").strip()
        if parent_status in VERIFIED_OR_HIGHER:
            unverified = [
                c["requirement_id"]
                for c in children
                if (c.get("status") or "").strip() not in VERIFIED_OR_HIGHER
            ]
            if unverified:
                errors.append(
                    f"Summary row {parent_id} marked {parent_status} while child requirements are unverified: {unverified}"
                )

    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate docs/requirements.csv traceability")
    parser.add_argument(
        "--file",
        type=Path,
        default=Path("docs/requirements.csv"),
        help="Path to requirements CSV",
    )
    parser.add_argument(
        "--mode",
        choices=("foundation", "release"),
        default="foundation",
        help="Validation mode: foundation (default) or release",
    )
    args = parser.parse_args(argv)

    repo_root = Path.cwd()
    errors = validate_requirements(args.file, repo_root=repo_root, mode=args.mode)
    if errors:
        print(f"Traceability check FAILED ({len(errors)} issue(s), mode={args.mode}):")
        for err in errors:
            print(f"  - {err}")
        return 1
    print(f"Traceability check PASSED (mode={args.mode}, file={args.file})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
