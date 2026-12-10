"""DES APY web report pull + quality profile (F08 input, 2015-16 onwards).

`live`: one GET (CSRF token) + one POST per year range on one cookie session, spaced by the
manifest rate limit. Each POST writes, under `<out_dir>/` (git-ignored artifacts: rights UNKNOWN):
`<STATE>_<start>-<end>.html` (raw page), `.request.json` (form params without the CSRF token,
sha256, byte count, fetch time), `.rows.jsonl`, `.rejections.jsonl`, `.quarantine.jsonl`,
`.quality.json`. With `--compare-ogd rows.jsonl` it also writes `crossval.json`.

`offline`: reparse an already-saved raw page (no network); the raw file is not rewritten.
"""

import argparse
import asyncio
import hashlib
import json
from collections.abc import Sequence
from pathlib import Path

from farmmargin.core.clock import SystemClock
from farmmargin.domain.admin import AdminHistory, load_admin_history
from farmmargin.domain.sources.manifest import load_manifest
from farmmargin.infrastructure.providers.des_apy_web import (
    ApyRow,
    DesApyCapture,
    DesApyRequest,
    DesApyWebAdapter,
    ParseResult,
    Provenance,
    cross_validate,
    parse_report,
    profile_quality,
)
from farmmargin.infrastructure.providers.http import FetchPolicy, build_client, tls_context_with

MANIFEST = Path("data/manifests/des_apy_web.yaml")
SOURCE_ID = "des_apy_web"


def _history(request: DesApyRequest) -> AdminHistory | None:
    path = Path(f"data/reference/admin/{request.state_id}-admin-history.yaml")
    return load_admin_history(path) if path.exists() else None


def write_outputs(
    out_dir: Path, stem: str, result: ParseResult, request: DesApyRequest, meta: dict[str, object]
) -> dict[str, object]:
    out_dir.mkdir(parents=True, exist_ok=True)
    base = out_dir / stem
    Path(f"{base}.request.json").write_text(
        json.dumps({**meta, "params": request.public_params()}, indent=1), "utf-8"
    )
    with Path(f"{base}.rows.jsonl").open("w", encoding="utf-8") as fh:
        for row in result.rows:
            fh.write(row.model_dump_json() + "\n")
    with Path(f"{base}.rejections.jsonl").open("w", encoding="utf-8") as fh:
        for rej in result.rejections:
            fh.write(rej.model_dump_json() + "\n")
    profile, quarantined = profile_quality(result, _history(request))
    with Path(f"{base}.quarantine.jsonl").open("w", encoding="utf-8") as fh:
        for q in quarantined:
            fh.write(q.model_dump_json() + "\n")
    profile = {"raw_sha256": meta["sha256"], **profile}
    Path(f"{base}.quality.json").write_text(
        json.dumps(profile, indent=1, ensure_ascii=False), "utf-8"
    )
    return profile


def _summary(profile: dict[str, object]) -> dict[str, object]:
    keep = ("rows", "rejections", "agri_years", "districts_per_year", "crops", "missing_by_field",
            "exact_duplicates", "conflicting_keys", "yield_check", "quarantine")  # fmt: skip
    return {k: profile[k] for k in keep if k in profile}


async def live(out_dir: Path, requests: Sequence[DesApyRequest], ogd: Path | None) -> None:
    adapter = DesApyWebAdapter(load_manifest(MANIFEST))
    # data.desagri.gov.in sends leaf <- YR2 only; add the pinned Root YR <- ISRG Root X1 cross-sign.
    tls = tls_context_with(("letsencrypt-root-yr-by-x1.pem",))
    async with build_client(verify=tls) as client:
        captures = await adapter.fetch_reports(
            client, requests, clock=SystemClock(), policy=FetchPolicy(total_deadline_seconds=180)
        )
    web_rows: list[ApyRow] = []
    for cap in captures:
        r = cap.request
        stem = f"{r.state_id}_{r.start_year}-{r.end_year}"
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / f"{stem}.html").write_bytes(cap.content)
        result = adapter.parse(cap)
        web_rows.extend(result.rows)
        meta: dict[str, object] = {
            "mode": "live", "source_id": SOURCE_ID, "sha256": cap.sha256,
            "bytes": len(cap.content), "fetched_at": cap.fetched_at.isoformat()
            if cap.fetched_at else None,
        }  # fmt: skip
        print(stem, json.dumps(_summary(write_outputs(out_dir, stem, result, r, meta)), indent=1))
    if ogd is not None:
        rows = [json.loads(line) for line in ogd.read_text("utf-8").splitlines() if line.strip()]
        xv = cross_validate(web_rows, rows)
        (out_dir / "crossval.json").write_text(
            json.dumps(xv, indent=1, ensure_ascii=False), "utf-8"
        )
        print(json.dumps(xv, indent=1, ensure_ascii=False))


def offline(out_dir: Path, raw: Path, request: DesApyRequest) -> None:
    content = raw.read_bytes()
    cap = DesApyCapture(
        request=request, content=content, sha256=hashlib.sha256(content).hexdigest(),
        fetched_at=None,
    )  # fmt: skip
    prov = Provenance(
        source_id=SOURCE_ID, state_code=request.state_code, start_year=request.start_year,
        end_year=request.end_year, raw_sha256=cap.sha256, fetched_at=None,
    )  # fmt: skip
    result = parse_report(content.decode("utf-8"), prov)
    meta: dict[str, object] = {
        "mode": "offline_reparse_of_probe_capture", "source_id": SOURCE_ID, "raw_file": raw.name,
        "sha256": cap.sha256, "bytes": len(content), "fetched_at": None,
        "note": "capture time was not recorded by the probe; CSRF token never stored",
    }  # fmt: skip
    stem = f"{request.state_id}_{request.start_year}-{request.end_year}"
    print(json.dumps(_summary(write_outputs(out_dir, stem, result, request, meta)), indent=1))


def _range(text: str) -> tuple[int, int]:
    start, _, end = text.partition("-")
    return int(start), int(end or start)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("live", "offline"))
    parser.add_argument("out_dir", type=Path)
    parser.add_argument("--state", type=int, default=28, help="DES state code (AP = 28)")
    parser.add_argument(
        "--range", action="append", required=True, help="start-end agri start years, e.g. 2015-2022"
    )
    parser.add_argument("--html", type=Path, help="offline: saved raw page")
    parser.add_argument("--compare-ogd", type=Path, help="live: OGD rows.jsonl to cross-validate")
    args = parser.parse_args()
    reqs = [
        DesApyRequest(state_code=args.state, start_year=s, end_year=e)
        for s, e in map(_range, args.range)
    ]
    if args.mode == "offline":
        if args.html is None or len(reqs) != 1:
            raise SystemExit("offline needs --html and exactly one --range")
        offline(args.out_dir, args.html, reqs[0])
    else:
        asyncio.run(live(args.out_dir, reqs, args.compare_ogd))
