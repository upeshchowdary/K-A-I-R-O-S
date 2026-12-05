"""Environment, compatibility, and prerequisite checker for AVIO FarmMargin AI.

Collects redacted host capabilities and verifies required vs. optional tools
by profile. Never collects serial numbers, machine IDs, hostnames, or secrets.
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os
import platform
import shutil
import subprocess
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Literal, TypedDict

Status = Literal["OK", "MISSING", "UNAVAILABLE", "UNSUPPORTED", "INFO"]

PROFILES: dict[str, set[str]] = {
    "local": {"python_supported", "uv"},
    "infra": {"python_supported", "uv", "docker", "docker_compose", "docker_daemon"},
    "audit": {"python_supported", "uv", "gitleaks", "pip_audit"},
    "ci": {"python_supported", "uv", "git", "git_repo"},
}


class HostInfo(TypedDict):
    os: str
    arch: str
    cpu_logical: int | None
    ram_gb: float | None
    disk_free_gb: float
    disk_total_gb: float


class DoctorReport(TypedDict):
    profile: str
    status: Literal["PASS", "FAIL"]
    failed_required: list[str]
    host: HostInfo
    checks: list[dict[str, Any]]


@dataclass(frozen=True)
class CheckResult:
    name: str
    category: Literal["runtime", "tooling", "infra", "security", "optional"]
    status: Status
    required_for_profile: bool
    version: str | None = None
    detail: str | None = None


def _redact_path(raw: str | None) -> str | None:
    if not raw:
        return raw
    home = str(Path.home())
    redacted = raw.replace(home, "~")
    user = os.environ.get("USERNAME") or os.environ.get("USER")
    if user and user in redacted:
        redacted = redacted.replace(user, "<user>")
    return redacted


def _run_cmd(args: list[str], timeout_s: float = 5.0) -> tuple[int | None, str]:
    try:
        proc = subprocess.run(
            args,
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
        out = (proc.stdout or proc.stderr or "").strip()
        first_line = out.splitlines()[0] if out else ""
        return proc.returncode, _redact_path(first_line) or ""
    except FileNotFoundError:
        return None, "command not found"
    except subprocess.TimeoutExpired:
        return -1, f"timed out after {timeout_s}s"
    except OSError as exc:
        return -1, _redact_path(str(exc)) or "os error"


def _get_ram_gb() -> float | None:
    if sys.platform == "win32":

        class _MemoryStatusEx(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong),
                ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        mem = _MemoryStatusEx()
        mem.dwLength = ctypes.sizeof(_MemoryStatusEx)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(mem)):
            return round(float(mem.ullTotalPhys) / (1024**3), 2)
        return None
    meminfo = Path("/proc/meminfo")
    if meminfo.exists():
        for line in meminfo.read_text(encoding="utf-8", errors="ignore").splitlines():
            if line.startswith("MemTotal:"):
                kb = int(line.split()[1])
                return round(kb / (1024**2), 2)
    return None


def _probe_binary(
    name: str,
    cmd: list[str],
    category: Literal["runtime", "tooling", "infra", "security", "optional"],
    required: bool,
    timeout_s: float = 5.0,
) -> CheckResult:
    exe = shutil.which(cmd[0])
    if exe is None:
        return CheckResult(
            name=name,
            category=category,
            status="MISSING",
            required_for_profile=required,
            detail=f"{cmd[0]} not found on PATH",
        )
    rc, output = _run_cmd(cmd, timeout_s=timeout_s)
    if rc == 0:
        return CheckResult(
            name=name,
            category=category,
            status="OK",
            required_for_profile=required,
            version=output or "available",
            detail=_redact_path(exe),
        )
    return CheckResult(
        name=name,
        category=category,
        status="UNAVAILABLE",
        required_for_profile=required,
        detail=output or f"exit={rc}",
    )


def _probe_gpu() -> CheckResult:
    exe = shutil.which("nvidia-smi")
    if exe is None:
        return CheckResult(
            name="gpu_nvidia",
            category="optional",
            status="UNAVAILABLE",
            required_for_profile=False,
            detail="nvidia-smi not found (CPU mode only)",
        )
    rc, output = _run_cmd(
        ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"],
        timeout_s=5.0,
    )
    if rc == 0 and output:
        return CheckResult(
            name="gpu_nvidia",
            category="optional",
            status="OK",
            required_for_profile=False,
            version=output,
            detail="read-only nvidia-smi query",
        )
    return CheckResult(
        name="gpu_nvidia",
        category="optional",
        status="UNAVAILABLE",
        required_for_profile=False,
        detail=output or "nvidia-smi returned no GPU info",
    )


def _probe_pip_audit(required: bool) -> CheckResult:
    if shutil.which("pip-audit"):
        return _probe_binary("pip_audit", ["pip-audit", "--version"], "security", required)
    if shutil.which("uv"):
        rc, output = _run_cmd(["uv", "run", "--no-sync", "pip-audit", "--version"], timeout_s=8.0)
        if rc == 0:
            return CheckResult(
                name="pip_audit",
                category="security",
                status="OK",
                required_for_profile=required,
                version=output,
                detail="via uv run --no-sync",
            )
    return CheckResult(
        name="pip_audit",
        category="security",
        status="MISSING",
        required_for_profile=required,
        detail="pip-audit not found on PATH or active uv environment",
    )


def run_doctor(profile: str = "local", repo_root: Path | None = None) -> DoctorReport:
    if profile not in PROFILES:
        raise ValueError(f"Unsupported profile {profile!r}; expected one of {sorted(PROFILES)}")
    required = PROFILES[profile]
    root = repo_root or Path.cwd()
    disk = shutil.disk_usage(root)
    py_ver = f"{sys.version_info[0]}.{sys.version_info[1]}.{sys.version_info[2]}"
    py_supported = sys.version_info[:2] in {(3, 11), (3, 12)}

    checks: list[CheckResult] = [
        CheckResult(
            name="python_supported",
            category="runtime",
            status="OK" if py_supported else "UNSUPPORTED",
            required_for_profile="python_supported" in required,
            version=py_ver,
            detail="Supported versions: 3.11 or 3.12 (selected: 3.12)"
            if py_supported
            else f"Python {py_ver} outside supported 3.11/3.12 range",
        ),
        _probe_binary("uv", ["uv", "--version"], "tooling", "uv" in required),
        _probe_binary("git", ["git", "--version"], "tooling", "git" in required),
        CheckResult(
            name="git_repo",
            category="tooling",
            status="OK" if (root / ".git").exists() else "UNAVAILABLE",
            required_for_profile="git_repo" in required,
            detail=".git present"
            if (root / ".git").exists()
            else ".git absent (non-git workspace)",
        ),
        _probe_binary("docker", ["docker", "--version"], "infra", "docker" in required),
        _probe_binary(
            "docker_compose",
            ["docker", "compose", "version"],
            "infra",
            "docker_compose" in required,
        ),
        _probe_binary(
            "docker_daemon",
            ["docker", "info", "--format", "{{.ServerVersion}}"],
            "infra",
            "docker_daemon" in required,
            timeout_s=6.0,
        ),
        _probe_binary("gitleaks", ["gitleaks", "version"], "security", "gitleaks" in required),
        _probe_pip_audit("pip_audit" in required),
        _probe_binary("trivy", ["trivy", "--version"], "security", False),
        _probe_binary("pre_commit", ["pre-commit", "--version"], "tooling", False),
        _probe_binary("make", ["make", "--version"], "tooling", False),
        _probe_binary("rustc", ["rustc", "--version"], "optional", False),
        _probe_binary("cargo", ["cargo", "--version"], "optional", False),
        _probe_gpu(),
    ]

    failed_required = [c.name for c in checks if c.required_for_profile and c.status != "OK"]
    return {
        "profile": profile,
        "status": "PASS" if not failed_required else "FAIL",
        "failed_required": failed_required,
        "host": {
            "os": f"{platform.system()} {platform.release()}",
            "arch": platform.machine(),
            "cpu_logical": os.cpu_count(),
            "ram_gb": _get_ram_gb(),
            "disk_free_gb": round(disk.free / (1024**3), 2),
            "disk_total_gb": round(disk.total / (1024**3), 2),
        },
        "checks": [asdict(c) for c in checks],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="AVIO FarmMargin AI environment doctor")
    parser.add_argument(
        "--profile",
        choices=sorted(PROFILES),
        default="local",
        help="Prerequisite profile to enforce (default: local)",
    )
    parser.add_argument("--json", action="store_true", help="Emit redacted JSON report")
    args = parser.parse_args(argv)

    report = run_doctor(profile=args.profile)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        host = report["host"]
        print(
            f"Doctor profile={report['profile']} status={report['status']} "
            f"os={host['os']} arch={host['arch']} cpu={host['cpu_logical']} "
            f"ram_gb={host['ram_gb']} disk_free_gb={host['disk_free_gb']}"
        )
        for c in report["checks"]:
            req = "REQ" if c["required_for_profile"] else "OPT"
            ver = f" ({c['version']})" if c["version"] else ""
            det = f" - {c['detail']}" if c["detail"] else ""
            print(f"  [{req}] {c['name']:18s}: {c['status']}{ver}{det}")
        if report["failed_required"]:
            print(
                f"Missing/unavailable required prerequisites: {', '.join(report['failed_required'])}"
            )
    return 0 if report["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
