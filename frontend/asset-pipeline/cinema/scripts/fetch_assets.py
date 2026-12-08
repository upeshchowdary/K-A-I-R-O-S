"""Download CC0 source materials listed in config/assets.json and write ASSET_MANIFEST.json.

Usage (from repo root): python -I frontend/asset-pipeline/cinema/scripts/fetch_assets.py [--out artifacts/frontend/cinema/assets]
Idempotent: files whose sha256 is already in the manifest and present on disk are skipped. Provider md5 is verified.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
CFG = ROOT / "frontend/asset-pipeline/cinema/config/assets.json"
MANIFEST = ROOT / "docs/frontend/overview/ASSET_MANIFEST.json"
UA = {"User-Agent": "kairos-asset-fetch/0.1 (python-urllib)"}


def get_json(url: str) -> dict:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return json.load(r)


def download(url: str, dest: Path) -> tuple[str, str]:
    md5, sha = hashlib.md5(), hashlib.sha256()
    tmp = dest.with_suffix(dest.suffix + ".part")
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=300) as r, open(tmp, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
            md5.update(chunk)
            sha.update(chunk)
    tmp.replace(dest)  # atomic
    return md5.hexdigest(), sha.hexdigest()


def _fetch_one(out: Path, known: dict, rel: str, entry: dict, aid: str, kind: str, res: str, use: str, page: str) -> None:
    dest = out / rel
    if rel in known and dest.exists():
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    md5, sha = download(entry["url"], dest)
    if md5 != entry["md5"]:
        dest.unlink()
        raise SystemExit(f"md5 mismatch for {entry['url']}")
    known[rel] = {"file": rel, "asset": aid, "map": kind, "res": res, "url": entry["url"], "page": page,
                  "license": "CC0-1.0 (https://polyhaven.com/license)", "bytes": entry["size"], "md5": md5, "sha256": sha,
                  "use": use, "accessed": time.strftime("%Y-%m-%d")}
    print(f"ok {rel} {entry['size'] // 1024} KB", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / "artifacts/frontend/cinema/assets"))
    args = ap.parse_args()
    out = Path(args.out)
    cfg = json.loads(CFG.read_text(encoding="utf8"))
    manifest = json.loads(MANIFEST.read_text(encoding="utf8")) if MANIFEST.exists() else {"assets": []}
    known = {a["file"]: a for a in manifest["assets"]}
    for item in cfg["polyhaven"]:
        aid, res = item["id"], item["res"]
        files = get_json(f"https://api.polyhaven.com/files/{aid}")
        for mapname, fmt in cfg["maps"].items():
            entry = files.get(mapname, {}).get(res, {}).get(fmt)
            if not entry:
                print(f"MISSING {aid} {mapname} {res} {fmt}")
                continue
            rel = f"polyhaven/{aid}/{Path(entry['url']).name}"
            dest = out / rel
            if rel in known and dest.exists():
                continue
            dest.parent.mkdir(parents=True, exist_ok=True)
            md5, sha = download(entry["url"], dest)
            if md5 != entry["md5"]:
                dest.unlink()
                raise SystemExit(f"md5 mismatch for {entry['url']}")
            known[rel] = {"file": rel, "asset": aid, "map": mapname, "res": res, "url": entry["url"],
                          "page": f"https://polyhaven.com/a/{aid}", "license": "CC0-1.0 (https://polyhaven.com/license)",
                          "bytes": entry["size"], "md5": md5, "sha256": sha, "use": item["use"],
                          "accessed": time.strftime("%Y-%m-%d")}
            print(f"ok {rel} {entry['size'] // 1024} KB")
    for item in cfg.get("hdris", []):
        aid, res = item["id"], item["res"]
        entry = get_json(f"https://api.polyhaven.com/files/{aid}")["hdri"][res]["hdr"]
        rel = f"polyhaven_hdri/{Path(entry['url']).name}"
        _fetch_one(out, known, rel, entry, aid, "hdri", res, item["use"], f"https://polyhaven.com/a/{aid}")
    for item in cfg.get("models", []):
        aid, res = item["id"], item["res"]
        entry = get_json(f"https://api.polyhaven.com/files/{aid}")["blend"][res]["blend"]
        base = f"polyhaven_models/{aid}"
        _fetch_one(out, known, f"{base}/{Path(entry['url']).name}", entry, aid, "blend", res, item["use"], f"https://polyhaven.com/a/{aid}")
        for inc_rel, inc in entry.get("include", {}).items():
            _fetch_one(out, known, f"{base}/{inc_rel}", inc, aid, "texture", res, item["use"], f"https://polyhaven.com/a/{aid}")
    manifest = {"$comment": "Third-party source assets for the Overview film. Binary files live in artifacts/frontend/cinema/assets/ (git-ignored); never in public/.",
                "assets": sorted(known.values(), key=lambda a: a["file"])}
    MANIFEST.write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf8")
    print(f"manifest: {len(known)} files")


if __name__ == "__main__":
    main()
