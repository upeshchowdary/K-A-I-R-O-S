"""Pull monthly mandi arrivals (tonnes) for Andhra Pradesh into git-ignored artifacts/agmarknet_arrivals/.

Source: AGMARKNET 2.0 (Directorate of Marketing & Inspection), public menu "Reports > Price Trend
Reports > Market Arrivals (Month), all markets". That page has no login and no CAPTCHA, robots.txt
allows it, and the site's copyright policy allows free reproduction with acknowledgement of
agmarknet.gov.in. The day-by-day "Price & Arrival" reports DO ask for a CAPTCHA and are not used.

One request at a time, 10 a minute, every reply cached, so a rerun continues where it stopped. If
the site ever answers with a CAPTCHA, a login or a "too many requests" reply, the run stops: it is
never worked around. One reply holds three months (the month, the month before, the same month a
year earlier), so a small set of requests covers every month, and overlaps show revisions.

curl is used because Windows verifies this site's certificate chain and Python's own list cannot.

    python scripts/supply/pull_arrivals.py            # all crops
    python scripts/supply/pull_arrivals.py 113 65     # chosen AGMARKNET commodity ids
"""

import json
import subprocess
import sys
import time
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "artifacts" / "agmarknet_arrivals"
API = "https://api.agmarknet.gov.in/v1"
AGENT = "kairos-research/0.1 (personal project)"
GAP_S = 6.2
AP = 2  # AGMARKNET's own state id
FIRST_YEAR = 2008  # earlier replies hold one mandi or none
IST = timezone(timedelta(hours=5, minutes=30))
# AGMARKNET 2.0 commodity ids and its names for them. Most useful crops first.
COMMODITIES = {
    2: "Paddy(Common)", 113: "Dry Chillies", 15: "Cotton", 4: "Maize", 10: "Groundnut",
    65: "Tomato", 35: "Turmeric", 6: "Bengal Gram(Gram)(Whole)", 8: "Black Gram(Urd Beans)(Whole)",
    9: "Green Gram(Moong)(Whole)", 45: "Red gram/Arhar/Tur(whole)", 23: "Onion", 19: "Banana",
    20: "Mango",
}  # fmt: skip


class Stop(RuntimeError):
    """The site asked us to stop (CAPTCHA, login, rate limit) or answered something unknown."""


def now() -> datetime:
    return datetime.now(IST)


def fetch(path: str) -> dict:
    """One polite request. A refusal raises Stop; a broken connection is retried a few times."""
    for attempt in range(5):
        done = subprocess.run(
            ["curl", "-sS", "-m", "90", "-A", AGENT, "-w", "\n%{http_code}", f"{API}/{path}"],
            capture_output=True, check=False,
        )  # fmt: skip
        time.sleep(GAP_S)
        if done.returncode == 0:
            body, _, code = done.stdout.decode("utf-8", "replace").rpartition("\n")
            if code == "200":
                reply = json.loads(body)
                if reply.get("success", reply.get("status")) is True:
                    return reply
                raise Stop(f"200 but not a success: {body[:200]}")
            if code[:1] == "4":
                raise Stop(f"HTTP {code}: {body[:200]}")
        print(f"  no answer ({done.returncode}), retry {attempt + 1}", flush=True)
        time.sleep(20 * (attempt + 1))
    raise Stop("gave up after 5 tries")


def months_of(year: int, month: int) -> set[tuple[int, int]]:
    before = (year, month - 1) if month > 1 else (year - 1, 12)
    return {(year, month), before, (year - 1, month)}


def requests_for(first: int, last: tuple[int, int]) -> list[tuple[int, int]]:
    """A small set of (year, month) requests whose replies cover every month from `first` on."""
    wanted = {(y, m) for y in range(first, last[0] + 1) for m in range(1, 13) if (y, m) <= last}
    chosen, left = [], set(wanted)
    # newest first: the oldest month still missing would waste a request on years before `first`
    while left:
        best = max(sorted(wanted, reverse=True), key=lambda q: len(months_of(*q) & left))
        chosen.append(best)
        left -= months_of(*best)
    return sorted(chosen, reverse=True)


def pull(commodity: int, year: int, month: int, fresh: bool) -> bool:
    """Save one reply. Returns False when it was already cached."""
    path = OUT / str(commodity) / f"{year}-{month:02d}.json"
    if path.exists() and not fresh:
        return False
    reply = fetch(
        "price-trend/wholesale-arrivals-monthly?report_mode=MarketwiseAll"
        f"&commodity={commodity}&year={year}&month={month}&state={AP}&district=0&export=false"
    )
    keep = {
        "commodity": commodity, "name": COMMODITIES.get(commodity), "year": year, "month": month,
        "fetched_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "title": reply.get("title"), "rows": reply.get("rows", []),
    }  # fmt: skip
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(keep, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)
    return True


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    today = now()
    last = (today.year, today.month)
    plan = requests_for(FIRST_YEAR, last)
    if not (OUT / "filters.json").exists():
        OUT.mkdir(parents=True, exist_ok=True)
        got = fetch("daily-price-arrival/filters")["data"]
        # the site's own list of which district each AP mandi is in
        keep = {
            "fetched_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "markets": [m for m in got["market_data"] if m.get("state_id") == AP],
            "districts": [d for d in got["district_data"] if d.get("state_id") == AP],
        }
        (OUT / "filters.json").write_text(
            json.dumps(keep, ensure_ascii=False, indent=1), encoding="utf-8"
        )
    for commodity in [int(a) for a in sys.argv[1:]] or list(COMMODITIES):
        new = 0
        for year, month in plan:
            # this month and the two before it are still being filled in by the mandis
            recent = (last[0] - year) * 12 + last[1] - month <= 2
            path = OUT / str(commodity) / f"{year}-{month:02d}.json"
            stale = recent and path.exists() and time.time() - path.stat().st_mtime > 86_400
            new += pull(commodity, year, month, fresh=stale)
        print(
            f"{commodity} {COMMODITIES.get(commodity)}: {len(plan)} replies, {new} new", flush=True
        )
    print("DONE", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Stop as err:
        raise SystemExit(f"STOPPED: {err}") from None
