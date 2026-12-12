"""Skill approval tooling. `keygen` and `sign` are for the human owner only.

  status                      approval / activation / readiness for all 18 skills
  fingerprint [skill ...]     content sha256 and review fingerprint (what a human signs)
  evidence <skill>            run the skill's mapped tests (JUnit) and store the outcomes under
                              artifacts/skill-evidence/<skill>.json, bound to the fingerprint
  keygen --out PATH --id ID   OWNER ONLY: passphrase-protected Ed25519 key OUTSIDE the repository;
                              prints the public entry to add to .agents/skill-reviewers.yaml
  sign <skill> --key PATH --id ID [--locale xx ...]
                              OWNER ONLY: re-runs the mapped tests itself, shows the fingerprint,
                              asks for the skill name and the key passphrase, and writes
                              .agents/skill-approvals/<skill>.json

An AI agent must never run `keygen` or `sign`, never hold the private key, and never write an
approval record by hand. A record written without the key fails signature verification.
"""

from __future__ import annotations

import argparse
import base64
import getpass
import json
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from farmmargin.intelligence.skill_runtime import load_skill_gate
from farmmargin.intelligence.skill_trust import (
    APPROVALS_DIR,
    build_record,
    dependency_fingerprints,
    load_invariant_map,
    normalise,
    review_fingerprint,
    sha256_text,
    sign_record,
)
from farmmargin.intelligence.skills import PRODUCTION_SKILLS, skill_path, validate_skill

REPO = Path.cwd()
EVIDENCE_DIR = Path("artifacts/skill-evidence")


def _fingerprints(name: str) -> tuple[str, str, str, dict[str, str]]:
    text = normalise(skill_path(REPO, name).read_text("utf-8"))
    res = validate_skill(text, repo_root=REPO, dir_name=name)
    if res.skill is None:
        raise SystemExit(f"{name}: invalid skill: {[str(e) for e in res.errors]}")
    deps = dependency_fingerprints(REPO, name, res.skill.tools, load_invariant_map(REPO))
    content = sha256_text(text)
    return res.skill.version, content, review_fingerprint(content, deps), deps


def cmd_status(_: argparse.Namespace) -> None:
    gate = load_skill_gate(REPO, now=datetime.now(UTC))
    smap = load_invariant_map(REPO)
    print(f"{'skill':22} {'approval':20} {'enabled':7} {'ready':5} {'activation':24} blocked")
    for name in PRODUCTION_SKILLS:
        st = gate.statuses[name]
        blocked = ",".join(smap[name].blocked_critical) if name in smap else "?"
        print(f"{name:22} {st.approval.status.value:20} {st.enabled!s:7} {st.ready!s:5} "
              f"{st.activation.value:24} {blocked}")  # fmt: skip


def cmd_fingerprint(args: argparse.Namespace) -> None:
    for name in args.skills or PRODUCTION_SKILLS:
        version, content, review, deps = _fingerprints(name)
        print(f"{name} v{version}\n  content_sha256     {content}\n  review_fingerprint {review}"
              f"\n  dependencies       {len(deps)}")  # fmt: skip


def run_evidence(name: str) -> dict[str, object]:
    """Run exactly the mapped tests; outcome per test is passed/failed/skipped/error/not_run."""
    _, _, review, _ = _fingerprints(name)
    sm = load_invariant_map(REPO)[name]
    nodes = sorted({t for i in sm.invariants for t in i.tests})
    outcomes: dict[str, str] = dict.fromkeys(nodes, "not_run")
    if nodes:
        with tempfile.TemporaryDirectory() as tmp:
            xml = Path(tmp) / "junit.xml"
            subprocess.run(
                [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider",
                 f"--junitxml={xml}", *nodes],
                check=False, capture_output=True,
            )  # fmt: skip
            if xml.is_file():
                for case in ET.parse(xml).getroot().iter("testcase"):
                    mod = (case.get("classname") or "").replace(".", "/") + ".py"
                    base = case.get("name", "").split("[")[0]
                    node = f"{mod}::{base}"
                    if node not in outcomes:
                        continue
                    tags = {child.tag for child in case}
                    state = ("failed" if "failure" in tags else "error" if "error" in tags
                             else "skipped" if "skipped" in tags else "passed")  # fmt: skip
                    prev = outcomes[node]
                    order = ["passed", "skipped", "error", "failed"]
                    if prev == "not_run" or order.index(state) > order.index(prev):
                        outcomes[node] = state
    counts = {k: sum(1 for v in outcomes.values() if v == k)
              for k in ("passed", "failed", "skipped", "error", "not_run")}  # fmt: skip
    counts["blocked_invariants"] = len([i for i in sm.invariants if i.status.value == "blocked"])
    return {"review_fingerprint": review, "outcomes": outcomes, "counts": counts,
            "generated_at": datetime.now(UTC).isoformat().replace("+00:00", "Z")}  # fmt: skip


def cmd_evidence(args: argparse.Namespace) -> None:
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    for name in args.skills or PRODUCTION_SKILLS:
        ev = run_evidence(name)
        (EVIDENCE_DIR / f"{name}.json").write_text(json.dumps(ev, indent=1), "utf-8")
        print(name, ev["counts"])


def _outside_repo(path: Path) -> bool:
    resolved = path.expanduser().resolve()
    return REPO.resolve() not in (resolved, *resolved.parents)


def cmd_keygen(args: argparse.Namespace) -> None:
    out = Path(args.out).expanduser()
    if not _outside_repo(out) or out.exists():
        raise SystemExit("Key path must be outside the repository and must not exist yet")
    pw = getpass.getpass("New key passphrase (min 12 chars): ")
    if len(pw) < 12 or pw != getpass.getpass("Repeat passphrase: "):
        raise SystemExit("Passphrase too short or not repeated exactly")
    key = Ed25519PrivateKey.generate()
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
        serialization.BestAvailableEncryption(pw.encode("utf-8")),
    ))  # fmt: skip
    pub = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    print("Add this entry under `reviewers:` in .agents/skill-reviewers.yaml:")
    print(f"  - id: {args.id}\n    kind: human\n    public_key: {base64.b64encode(pub).decode()}")


def cmd_sign(args: argparse.Namespace) -> None:
    key_path = Path(args.key).expanduser()
    if not _outside_repo(key_path):
        raise SystemExit("Refusing a signing key stored inside the repository")
    name = args.skill
    version, content, review, deps = _fingerprints(name)
    # Evidence is produced here, in this process, never read from a file anyone could edit.
    print("Running the mapped tests for this exact fingerprint ...")
    ev = run_evidence(name)
    if ev.get("review_fingerprint") != review:
        raise SystemExit("Fingerprint changed while the tests ran; run sign again")
    sm = load_invariant_map(REPO)[name]
    if sm.blocked_critical:
        raise SystemExit(f"Blocked safety-critical invariants: {sm.blocked_critical}")
    outcomes = ev["outcomes"]
    if not isinstance(outcomes, dict) or any(v != "passed" for v in outcomes.values()):
        raise SystemExit(f"Not all mapped tests passed: {ev['counts']}")
    print(f"Skill {name} v{version}\nreview_fingerprint {review}\nlocales {args.locale or 'all'}")
    if input("Type the skill name to approve this exact procedure: ").strip() != name:
        raise SystemExit("Not confirmed; nothing written")
    pw = getpass.getpass("Key passphrase: ").encode("utf-8")
    key = serialization.load_pem_private_key(key_path.read_bytes(), password=pw)
    if not isinstance(key, Ed25519PrivateKey):
        raise SystemExit("Not an Ed25519 key")
    pub = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    record = sign_record(
        build_record(skill_name=name, skill_version=version, content_sha256=content, deps=deps,
                     reviewer_id=args.id, public_key=pub, approved_at=datetime.now(UTC),
                     evidence=ev, locales=args.locale or ()),
        key,
    )  # fmt: skip
    (REPO / APPROVALS_DIR).mkdir(parents=True, exist_ok=True)
    (REPO / APPROVALS_DIR / f"{name}.json").write_text(json.dumps(record, indent=1), "utf-8")
    print(f"Approval written for {name}. Activation is a separate owner step.")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("status").set_defaults(fn=cmd_status)
    f = sub.add_parser("fingerprint")
    f.add_argument("skills", nargs="*")
    f.set_defaults(fn=cmd_fingerprint)
    e = sub.add_parser("evidence")
    e.add_argument("skills", nargs="*")
    e.set_defaults(fn=cmd_evidence)
    k = sub.add_parser("keygen")
    k.add_argument("--out", required=True)
    k.add_argument("--id", required=True)
    k.set_defaults(fn=cmd_keygen)
    s = sub.add_parser("sign")
    s.add_argument("skill", choices=PRODUCTION_SKILLS)
    s.add_argument("--key", required=True)
    s.add_argument("--id", required=True)
    s.add_argument("--locale", action="append")
    s.set_defaults(fn=cmd_sign)
    args = p.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
