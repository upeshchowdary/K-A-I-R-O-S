"""Pull Andhra Pradesh mandi price history from data.gov.in into git-ignored artifacts/ogd_prices/.

Source: AGMARKNET / DMI "Variety-wise Daily Market Prices" via data.gov.in (GODL-India), resource
35985678-0d79-46b4-9ed6-6f13308a1d24. Rows are kept exactly as reported: market, crop, variety and
grade labels are NOT merged or renamed here, because the historical market mapping is not approved.

The feed's default row order changes from one request to the next, so plain paging repeats some rows
and silently misses others (a quarter of the paddy rows on 2026-12-24). Pages are therefore asked
for in date order, and each page starts a little before the last one ended, because rows of the same
day can still swap places. A label counts as complete only when its distinct rows reach the total.

One request at a time, at the source manifest's 10 requests a minute. Every page is cached, so a
rerun continues where it stopped. The API key is read from the environment or .env and never
written or printed.

    python scripts/prices/pull_history.py            # all crops
    python scripts/prices/pull_history.py Tomato     # chosen labels
"""

import gzip
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "artifacts" / "ogd_prices"
URL = "https://api.data.gov.in/resource/35985678-0d79-46b4-9ed6-6f13308a1d24"
STATE = "Andhra Pradesh"
PAGE = 5000
OVERLAP = 400  # more than one day's rows for any crop
GAP_S = 6.2
# Labels exactly as AGMARKNET writes them. The feed changed several names over the years, so both the
# old and the new name are pulled ("Paddy(Dhan)(Common)" holds most of the paddy history). A missing
# space before a bracket is a different label to the feed: old rows have the space, new ones do not.
LABELS = [
    "Paddy(Dhan)(Common)", "Paddy(Common)", "Dry Chillies", "Chili Red", "Tomato", "Cotton",
    "Maize", "Groundnut", "Turmeric", "Onion", "Black Gram (Urd Beans)(Whole)",
    "Black Gram(Urd Beans)(Whole)", "Green Gram (Moong)(Whole)", "Green Gram(Moong)(Whole)",
    "Bengal Gram(Gram)(Whole)", "Arhar (Tur/Red Gram)(Whole)", "Arhar(Tur/Red Gram)(Whole)",
    "Red gram/Arhar/Tur(whole)", "Red Gram", "Banana", "Mango", "Lemon", "Lime",
    "Mousambi(Sweet Lime)", "Jowar(Sorghum)", "Bajra(Pearl Millet/Cumbu)", "Ragi (Finger Millet)",
    "Ragi(Finger Millet)",
    "Sesamum(Sesame,Gingelly,Til)", "Sunflower", "Sunflower Seed",
    "Castor Seed", "Green Chilli", "Brinjal", "Potato", "Papaya", "Coconut", "Gur(Jaggery)",
]  # fmt: skip


def api_key() -> str:
    key = os.environ.get("OGD_API_KEY")
    if not key:
        for line in (ROOT / ".env").read_text(encoding="utf-8").splitlines():
            if line.startswith("OGD_API_KEY="):
                key = line.split("=", 1)[1].strip().strip("\"'")
    if not key:
        raise SystemExit("OGD_API_KEY is not set")
    return key


def slug(label: str) -> str:
    """Folder name. A label without the space gets its own folder, or it would read the other's pages."""
    name = re.sub(r"[^A-Za-z0-9]+", "_", label).strip("_")
    twin = label.replace("(", " (", 1)
    return f"{name}_nospace" if " (" not in label and twin in LABELS else name


def page(key: str, label: str, offset: int, known: int) -> dict:
    """One page. `known` is the total seen so far: the feed now and then answers "0 rows" by mistake."""
    path = OUT / slug(label) / f"d{offset:07d}.json.gz"
    if path.exists():
        with gzip.open(path, "rt", encoding="utf-8") as fh:
            return json.load(fh)
    query = urllib.parse.urlencode(
        {"api-key": key, "format": "json", "offset": offset, "limit": PAGE,
         "filters[State]": STATE, "filters[Commodity]": label, "sort[Arrival_Date]": "asc"}
    )  # fmt: skip
    for attempt in range(6):
        try:
            req = urllib.request.Request(
                f"{URL}?{query}", headers={"User-Agent": "farmmargin-ingest/0.1"}
            )
            with urllib.request.urlopen(req, timeout=120) as res:
                body = json.load(res)
            time.sleep(GAP_S)
            if body.get("records") is None or body.get("total") is None:
                raise ValueError("reply has no records or total")
            total = int(body["total"])
            if total < known or len(body["records"]) < min(PAGE, max(1, total - offset)):
                raise ValueError("short reply")
            keep = {"label": label, "offset": offset, "total": total,
                    "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    "records": body["records"]}  # fmt: skip
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            with gzip.open(tmp, "wt", encoding="utf-8") as fh:
                json.dump(keep, fh, ensure_ascii=False, separators=(",", ":"))
            tmp.replace(path)
            return keep
        except Exception as err:
            # Only the type is shown: an HTTP error's text can carry the URL, which holds the key.
            print(f"  {label} @{offset}: {type(err).__name__}, retry {attempt + 1}", flush=True)
            time.sleep(15 * (attempt + 1))
    raise RuntimeError(f"gave up on {label} at {offset}")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    key, summary = api_key(), {}
    done = OUT / "summary.json"
    if done.exists():
        summary = json.loads(done.read_text(encoding="utf-8"))
    for label in sys.argv[1:] or LABELS:
        seen, wrong, offset, total = set(), 0, 0, 0
        try:
            while offset == 0 or offset < total:
                got = page(key, label, offset, total)
                total = got["total"]
                for r in got["records"]:
                    wrong += r.get("State") != STATE or r.get("Commodity") != label
                    seen.add(json.dumps(r, sort_keys=True, ensure_ascii=False))
                if len(got["records"]) < PAGE:
                    break
                offset += PAGE - OVERLAP
            summary[label] = {"total": total, "unique": len(seen), "wrong_label": wrong,
                              "missing_or_repeated_in_source": total - len(seen)}  # fmt: skip
        except RuntimeError as err:
            summary[label] = {"error": str(err), "unique": len(seen)}
        print(label, summary[label], flush=True)
        done.write_text(json.dumps(summary, indent=1, ensure_ascii=False), encoding="utf-8")
    print("DONE", flush=True)


if __name__ == "__main__":
    main()
