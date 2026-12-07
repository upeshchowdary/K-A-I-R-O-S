"""Cross-platform task runner mirroring Makefile targets for Windows and POSIX hosts."""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

PENDING_COMMANDS: dict[str, str] = {
    "eval": "Deferred to Codex P05/P08 (gold datasets & model evaluation)",
    "bench": "Deferred to Codex P11/P12 (profiling, load & token benchmarks)",
}


def _run(cmd: list[str], *, env: dict[str, str] | None = None) -> int:
    merged_env = os.environ.copy()
    if env:
        merged_env.update(env)
    proc = subprocess.run(cmd, cwd=REPO_ROOT, env=merged_env, check=False)
    return proc.returncode


def cmd_doctor() -> int:
    return _run([sys.executable, "scripts/doctor.py", "--profile", "local"])


def cmd_seed_demo() -> int:
    return _run([sys.executable, "-m", "farmmargin.seed_demo"])


def cmd_worker() -> int:
    return _run([sys.executable, "-m", "farmmargin.local_jobs", "worker"])


def cmd_scheduler() -> int:
    return _run([sys.executable, "-m", "farmmargin.local_jobs", "scheduler"])


def cmd_ingest_weather() -> int:
    """One paced NASA POWER ingestion cycle (for an external daily timer)."""
    return _run([sys.executable, "-m", "farmmargin.ingest_cli", "run"])


def cmd_ingest_report() -> int:
    return _run([sys.executable, "-m", "farmmargin.ingest_cli", "report"])


def _schedule(name: str) -> list[str]:
    return [
        "--schedule",
        str(Path(__file__).resolve().parents[1] / f"data/reference/schedules/{name}.yaml"),
    ]


def cmd_ingest_gfs() -> int:
    """One paced NOAA GFS cycle (daily, after 06:00 UTC)."""
    return _run([sys.executable, "-m", "farmmargin.ingest_cli", "run", *_schedule("noaa_gfs_0p25")])


def cmd_ingest_prices() -> int:
    """One paced OGD mandi price cycle; also resumes the historical backfill."""
    return _run(
        [sys.executable, "-m", "farmmargin.ingest_cli", "run", *_schedule("ogd_market_prices")]
    )


def cmd_migrate() -> int:
    return _run([sys.executable, "-m", "farmmargin.infrastructure.migrations"])


def cmd_setup() -> int:
    uv = shutil.which("uv")
    if not uv:
        print("ERROR: uv executable not found on PATH", file=sys.stderr)
        return 1
    return _run([uv, "sync", "--locked"])


def cmd_infra_up() -> int:
    docker = shutil.which("docker")
    if not docker:
        print("BLOCKED_EXTERNAL: docker CLI not found on PATH", file=sys.stderr)
        return 1
    if _run([docker, "info", "--format", "{{.ServerVersion}}"]) != 0:
        print(
            "BLOCKED_EXTERNAL: Docker daemon is not running (see .agent/BLOCKERS.md BLK-001)",
            file=sys.stderr,
        )
        return 1
    return _run([docker, "compose", "up", "-d", "db", "cache"])


def cmd_lint() -> int:
    steps = [
        [sys.executable, "-m", "ruff", "format", "--check", "."],
        [sys.executable, "-m", "ruff", "check", "."],
        [sys.executable, "-m", "mypy", "src", "scripts", "tests"],
    ]
    for step in steps:
        rc = _run(step)
        if rc != 0:
            return rc
    return 0


def cmd_test() -> int:
    return _run(
        [
            sys.executable,
            "-m",
            "pytest",
            "-m",
            "unit or property",
            "--strict-markers",
        ]
    )


def cmd_test_integration() -> int:
    has_external_env = bool(
        os.environ.get("FARMMARGIN_TEST_DATABASE_URL", "").strip()
        and os.environ.get("FARMMARGIN_TEST_VALKEY_URL", "").strip()
    )
    if not has_external_env:
        print(
            "BLOCKED_EXTERNAL: Set both FARMMARGIN_TEST_DATABASE_URL and "
            "FARMMARGIN_TEST_VALKEY_URL to isolated test services. "
            "A running Docker daemon does not configure test connections.",
            file=sys.stderr,
        )
        return 2
    return _run(
        [
            sys.executable,
            "-m",
            "pytest",
            "-m",
            "db or integration",
            "--strict-markers",
        ]
    )


def cmd_audit() -> int:
    overall_rc = 0
    gitleaks = shutil.which("gitleaks")
    if not gitleaks:
        print("MISSING: gitleaks not installed", file=sys.stderr)
        overall_rc = 1
    else:
        mode_flag = "detect" if (REPO_ROOT / ".git").exists() else "dir"
        cfg_args = ["--config", ".gitleaks.toml"] if (REPO_ROOT / ".gitleaks.toml").exists() else []
        cmd = (
            [gitleaks, "detect", "--source", ".", "--redact", *cfg_args]
            if mode_flag == "detect"
            else [gitleaks, "dir", ".", "--redact", *cfg_args]
        )
        rc = _run(cmd)
        if rc != 0:
            overall_rc = rc

    rc_pip = _run([sys.executable, "-m", "pip_audit"])
    if rc_pip != 0:
        overall_rc = rc_pip

    trivy = shutil.which("trivy")
    if not trivy:
        print(
            "MISSING_SCANNER: trivy is not installed on host (see .agent/BLOCKERS.md BLK-003)",
            file=sys.stderr,
        )
        overall_rc = overall_rc or 2
    else:
        rc_trivy = _run(
            [
                trivy,
                "fs",
                "--scanners",
                "vuln,secret,misconfig",
                "--severity",
                "HIGH,CRITICAL",
                "--exit-code",
                "1",
                ".",
            ]
        )
        if rc_trivy != 0:
            overall_rc = rc_trivy

    return overall_rc


def cmd_verify() -> int:
    print("[verify] Step 1/5: lint")
    rc_lint = cmd_lint()
    print("[verify] Step 2/5: unit & property tests")
    rc_test = cmd_test()
    print("[verify] Step 3/5: requirements traceability check (foundation mode)")
    rc_req = _run([sys.executable, "scripts/check_requirements.py", "--mode", "foundation"])
    print("[verify] Step 4/5: integration tests")
    rc_int = cmd_test_integration()
    print("[verify] Step 5/5: security & dependency audit")
    rc_audit = cmd_audit()

    print(
        f"[verify] Summary: lint={rc_lint} test={rc_test} requirements={rc_req} "
        f"integration={rc_int} audit={rc_audit}"
    )
    if rc_lint or rc_test or rc_req:
        return 1
    if rc_int or rc_audit:
        print(
            "[verify] Unit/static foundation checks PASSED; integration or audit gates "
            "remain BLOCKED/INCOMPLETE (non-zero exit preserved honestly).",
            file=sys.stderr,
        )
        return 1
    return 0


def cmd_api() -> int:
    main_py = REPO_ROOT / "src" / "farmmargin" / "main.py"
    if not main_py.exists():
        print(
            "PENDING: src/farmmargin/main.py is not implemented (requires P01 gate -> AG08).",
            file=sys.stderr,
        )
        return 2
    return _run(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "farmmargin.main:create_app",
            "--factory",
            "--host",
            "127.0.0.1",
            "--port",
            "8000",
        ]
    )


COMMANDS = {
    "doctor": cmd_doctor,
    "setup": cmd_setup,
    "infra-up": cmd_infra_up,
    "lint": cmd_lint,
    "test": cmd_test,
    "test-integration": cmd_test_integration,
    "audit": cmd_audit,
    "verify": cmd_verify,
    "api": cmd_api,
    "migrate": cmd_migrate,
    "seed-demo": cmd_seed_demo,
    "worker": cmd_worker,
    "scheduler": cmd_scheduler,
    "ingest-weather": cmd_ingest_weather,
    "ingest-report": cmd_ingest_report,
    "ingest-gfs": cmd_ingest_gfs,
    "ingest-prices": cmd_ingest_prices,
}


def main(argv: list[str] | None = None) -> int:
    all_targets = sorted([*COMMANDS.keys(), *PENDING_COMMANDS.keys()])
    parser = argparse.ArgumentParser(description="AVIO FarmMargin AI task runner")
    parser.add_argument("target", choices=all_targets, help="Target command to run")
    args = parser.parse_args(argv)

    if args.target in PENDING_COMMANDS:
        print(f"NOT_IMPLEMENTED [{args.target}]: {PENDING_COMMANDS[args.target]}", file=sys.stderr)
        return 2
    return COMMANDS[args.target]()


if __name__ == "__main__":
    raise SystemExit(main())
