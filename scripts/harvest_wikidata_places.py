"""Harvest settlement coordinates from Wikidata (CC0) in 1-degree tiles (CD-P03-03).

Read-only and paced: one SPARQL query per tile, stored unchanged with its SHA-256 and retrieval time
under the git-ignored artifacts/ folder. Wikidata is a community source, used only as an
independent cross-check of official coordinates, never as the only source for a VERIFIED location.
"""

import argparse
import hashlib
import json
import time
import urllib.parse
import urllib.request
from datetime import UTC, datetime
from pathlib import Path

ENDPOINT = "https://query.wikidata.org/sparql"
AGENT = "farmmargin-ingest/0.1 (coordinate cross-check; low volume)"
QUERY = """SELECT ?item ?label ?lat ?lon ?a1label ?a2label ?a3label ?a4label WHERE {
  SERVICE wikibase:box { ?item wdt:P625 ?c .
    bd:serviceParam wikibase:cornerSouthWest "Point(%(w)s %(s)s)"^^geo:wktLiteral .
    bd:serviceParam wikibase:cornerNorthEast "Point(%(e)s %(n)s)"^^geo:wktLiteral . }
  ?item wdt:P17 wd:Q668 ; rdfs:label ?label .
  FILTER(LANG(?label) = "en")
  { ?item wdt:P31/wdt:P279* wd:Q486972 . }
  UNION { ?item wdt:P31 wd:Q515 . }
  UNION { ?item wdt:P31 wd:Q3957 . }
  UNION { ?item wdt:P31 wd:Q1549591 . }
  ?item p:P625/psv:P625 [ wikibase:geoLatitude ?lat ; wikibase:geoLongitude ?lon ] .
  OPTIONAL { ?item wdt:P131 ?a1 . OPTIONAL { ?a1 rdfs:label ?a1label . FILTER(LANG(?a1label) = "en") }
    OPTIONAL { ?a1 wdt:P131 ?a2 . OPTIONAL { ?a2 rdfs:label ?a2label . FILTER(LANG(?a2label) = "en") }
      OPTIONAL { ?a2 wdt:P131 ?a3 . OPTIONAL { ?a3 rdfs:label ?a3label . FILTER(LANG(?a3label) = "en") }
        OPTIONAL { ?a3 wdt:P131 ?a4 . OPTIONAL { ?a4 rdfs:label ?a4label . FILTER(LANG(?a4label) = "en") } }
      }
    }
  }
}"""


def fetch(url: str) -> bytes:
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": AGENT})
            with urllib.request.urlopen(request, timeout=120) as response:
                return bytes(response.read())
        except OSError as exc:  # timeouts and 429/5xx: back off, then stop the run
            if attempt == 2:
                raise SystemExit(f"Tile query failed: {type(exc).__name__}") from None
            time.sleep(60 * (attempt + 1))
    raise AssertionError("unreachable")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bbox", required=True, help="south,west,north,east in whole degrees")
    parser.add_argument("--out", required=True, type=Path, help="JSONL, one tile per line")
    parser.add_argument("--pause-s", type=float, default=5.0)
    args = parser.parse_args()
    s, w, n, e = (int(v) for v in args.bbox.split(","))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as sink:
        for lat in range(s, n):
            for lon in range(w, e):
                query = QUERY % {"s": lat, "w": lon, "n": lat + 1, "e": lon + 1}
                url = f"{ENDPOINT}?{urllib.parse.urlencode({'query': query, 'format': 'json'})}"
                retrieved_at = datetime.now(UTC).isoformat()
                content = fetch(url)
                rows = json.loads(content)["results"]["bindings"]
                sink.write(json.dumps({"tile": [lat, lon], "retrieved_at": retrieved_at,
                                       "sha256": hashlib.sha256(content).hexdigest(),
                                       "query": query, "rows": rows}) + "\n")  # fmt: skip
                print(f"tile {lat},{lon}: {len(rows)} rows", flush=True)
                time.sleep(args.pause_s)


if __name__ == "__main__":
    main()
