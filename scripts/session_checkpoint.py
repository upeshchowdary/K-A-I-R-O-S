"""Non-secret session checkpoint and context-recovery inspector.

Reads git/worktree status (if initialized), verifies docs/MASTER_SPEC.md SHA-256,
and summarizes recent entries from .agent/TEST_EVIDENCE.jsonl without committing,
resetting, or modifying user files.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

EXPECTED_MASTER_SHA256 = "1084844DDFF3A9076829B953DBD42C838246EC5A6A96E47702AB9F73A7775932"

SECRET_PATTERN = re.compile(
    r"(?i)(api[_-]?key|password|secret|token|bearer|postgres://|postgresql://|valkey://)\s*[:=]\s*\S+"
)


def redact_text(text: str) -> str:
    """Redact potential credential assignments from checkpoint/evidence text."""
    return SECRET_PATTERN.sub(lambda m: f"{m.group(1)}=[REDACTED]", text)


def sha256_file(path: Path) -> str | None:
    if not path.exists():
        return None
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest().upper()


def _git_info(repo_root: Path) -> dict[str, Any]:
    if not (repo_root / ".git").exists():
        return {"initialized": False, "branch": None, "revision": None, "dirty_entries": []}

    def _run_git(args: list[str]) -> str | None:
        proc = subprocess.run(
            ["git", *args],
            cwd=repo_root,
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        return proc.stdout.strip() if proc.returncode == 0 else None

    branch = _run_git(["branch", "--show-current"])
    revision = _run_git(["rev-parse", "HEAD"])
    status_raw = _run_git(["status", "--short"]) or ""
    entries = [line for line in status_raw.splitlines() if line.strip()]
    return {
        "initialized": True,
        "branch": branch or "UNBORN",
        "revision": revision or "NONE",
        "dirty_count": len(entries),
        "dirty_entries": [redact_text(e) for e in entries[:30]],
        "truncated": len(entries) > 30,
    }


def _tail_evidence(evidence_path: Path, limit: int = 5) -> list[dict[str, Any]]:
    if not evidence_path.exists():
        return []
    lines = [ln for ln in evidence_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    records: list[dict[str, Any]] = []
    for raw in lines[-limit:]:
        try:
            records.append(json.loads(raw))
        except json.JSONDecodeError:
            records.append({"raw": redact_text(raw[:160]), "parse_error": True})
    return records


def collect_checkpoint(
    repo_root: Path, expected_sha256: str = EXPECTED_MASTER_SHA256
) -> dict[str, Any]:
    master_path = repo_root / "docs" / "MASTER_SPEC.md"
    actual_sha = sha256_file(master_path)
    evidence_path = repo_root / ".agent" / "TEST_EVIDENCE.jsonl"
    return {
        "timestamp_utc": datetime.now(UTC).isoformat(),
        "master_spec_path": "docs/MASTER_SPEC.md",
        "master_sha256_expected": expected_sha256,
        "master_sha256_actual": actual_sha,
        "master_sha256_valid": actual_sha == expected_sha256,
        "git": _git_info(repo_root),
        "recent_evidence": _tail_evidence(evidence_path, limit=5),
    }


def append_evidence_record(
    evidence_path: Path,
    *,
    command: str,
    exit_code: int,
    environment: str,
    counts: str,
    artifact_path: str | None = None,
    artifact_sha256: str | None = None,
) -> dict[str, Any]:
    """Append a single redacted evidence record without overwriting prior entries."""
    evidence_path.parent.mkdir(parents=True, exist_ok=True)
    record: dict[str, Any] = {
        "timestamp_utc": datetime.now(UTC).isoformat(),
        "command": redact_text(command),
        "exit_code": exit_code,
        "environment": environment,
        "counts": redact_text(counts),
        "artifact_path": artifact_path,
        "artifact_sha256": artifact_sha256,
    }
    with evidence_path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(record) + "\n")
    return record


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Collect non-secret session checkpoint")
    parser.add_argument("--json", action="store_true", help="Output JSON payload")
    parser.add_argument(
        "--strict-hash",
        action="store_true",
        help="Exit nonzero if docs/MASTER_SPEC.md SHA-256 mismatches",
    )
    args = parser.parse_args(argv)

    repo_root = Path.cwd()
    payload = collect_checkpoint(repo_root)
    if args.json:
        print(json.dumps(payload, indent=2))
    else:
        git_state = payload["git"]
        print(
            f"Checkpoint UTC={payload['timestamp_utc']} | "
            f"master_sha_valid={payload['master_sha256_valid']} | "
            f"git_init={git_state['initialized']} | "
            f"recent_evidence={len(payload['recent_evidence'])}"
        )
    if args.strict_hash and not payload["master_sha256_valid"]:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
