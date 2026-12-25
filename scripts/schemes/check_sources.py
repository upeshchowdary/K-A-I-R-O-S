"""Re-check every quote in frontend/data/schemes against the official texts that were read.

    python scripts/schemes/check_sources.py            # report, exit 1 on any mismatch
    python scripts/schemes/check_sources.py --write     # also fill page numbers, sha256 and read dates from the evidence folder

Evidence: artifacts/schemes/{raw,text}/<source>.* and artifacts/schemes/manifest.json (git-ignored, on the build laptop only).
"""

import hashlib
import json
import pathlib
import re
import sys
import unicodedata
from itertools import pairwise

ROOT = pathlib.Path(__file__).resolve().parents[2]
EV, DATA = ROOT / "artifacts/schemes", ROOT / "frontend/data/schemes"


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", s)
    for a, b in {
        "\u2019": "'",
        "\u2018": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2013": "-",
        "\u2014": "-",
    }.items():
        s = s.replace(a, b)
    return re.sub(
        r"\s+", "", s
    ).lower()  # PDF text breaks words and lines anywhere, so spaces do not count


def pages(sid: str) -> list[tuple[int, str]]:
    t = (EV / "text" / f"{sid}.txt").read_text("utf-8")
    parts = re.split(r"\n=== page (\d+) ===\n", t)
    return (
        [(0, t)]
        if len(parts) == 1
        else [(int(parts[i]), parts[i + 1]) for i in range(1, len(parts), 2)]
    )


def find(sid: str, quote: str) -> int | None:
    q, ps = norm(quote), pages(sid)
    for n, t in ps:
        if q in norm(t):
            return n
    for (n, a), (_, b) in pairwise(ps):  # a sentence that runs over a page break
        if q in norm(a + b):
            return n
    return None


def cites(node):
    if isinstance(node, dict):
        if "quote" in node and "source" in node:
            yield node
        for v in node.values():
            yield from cites(v)
    elif isinstance(node, list):
        for v in node:
            yield from cites(v)


def main() -> int:
    write = "--write" in sys.argv
    man = json.loads((EV / "manifest.json").read_text("utf-8"))
    src = json.loads((DATA / "sources.json").read_text("utf-8"))
    sch = json.loads((DATA / "schemes.json").read_text("utf-8"))
    bad = n = 0
    for sid, s in src["sources"].items():
        m = man.get(sid)
        if not m:
            print("NO EVIDENCE", sid)
            bad += 1
            continue
        raw = EV / "raw" / f"{sid}.{m['kind']}"
        if hashlib.sha256(raw.read_bytes()).hexdigest() != m["sha256"]:
            print("RAW FILE CHANGED", sid)
            bad += 1
        if write:
            s.update(url=m["url"], sha256=m["sha256"], readOn=m["retrieved"][:10])
        elif s["sha256"] != m["sha256"]:
            print("SHA MISMATCH", sid)
            bad += 1
    for c in cites(sch):
        n += 1
        if c["source"] not in src["sources"]:
            print("UNKNOWN SOURCE", c)
            bad += 1
            continue
        p = find(c["source"], c["quote"])
        words = len(c["quote"].split())
        if p is None:
            print("QUOTE NOT FOUND", c["source"], "|", c["quote"])
            bad += 1
        elif write:
            c.pop("page", None)
            if p:
                c["page"] = p
        elif c.get("page", 0) != p:
            print("PAGE", c["source"], c.get("page"), "!=", p)
            bad += 1
        if words >= 25:
            print("QUOTE TOO LONG", words, c["quote"])
            bad += 1
    if write:
        for name, d in (("sources", src), ("schemes", sch)):
            (DATA / f"{name}.json").write_text(
                json.dumps(d, ensure_ascii=False, indent=1) + "\n", "utf-8"
            )
    print(f"{n} quotes from {len(src['sources'])} texts checked, {bad} problems")
    return 1 if bad else 0


sys.exit(main())
