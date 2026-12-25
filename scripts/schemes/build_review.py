"""Write docs/reviews/F11-scheme-rules-2026-12.md from the rules data, for a person to check clause by clause.

    python scripts/schemes/build_review.py

The last column is for the reviewer. Running this again overwrites the file, so copy a filled one first.
"""

import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
D = ROOT / "frontend/data/schemes"
OUT = ROOT / "docs/reviews/F11-scheme-rules-2026-12.md"
schemes = json.loads((D / "schemes.json").read_text("utf-8"))["schemes"]
src = json.loads((D / "sources.json").read_text("utf-8"))["sources"]


def rule(r: dict) -> str:
    op = r["op"]
    if op in ("AND", "OR"):
        return "(" + f" {op} ".join(rule(x) for x in r["args"]) + ")"
    if op == "NOT":
        return f"NOT {rule(r['arg'])}"
    if op == "IN":
        return f"{r['fact']} is one of {', '.join(map(str, r['values']))}"
    if op == "EQ":
        return f"{r['fact']} = {str(r['value']).lower() if isinstance(r['value'], bool) else r['value']}"
    return f"{r['fact']} {'<=' if op == 'LTE' else '>='} {r['value']} {r['unit']}"


def cell(s: str) -> str:
    return s.replace("|", "\\|").replace("\n", " ")


def cite(c: dict) -> str:
    s = src[c["source"]]
    url = s["url"].replace("(", "%28").replace(")", "%29").replace(" ", "%20") + (
        f"#page={c['page']}" if c.get("page") else ""
    )
    at = ", ".join(x for x in (f"p. {c['page']}" if c.get("page") else "", c.get("where", "")) if x)
    return cell(
        f"“{c['quote']}” [{s['title']}]({url}){', ' + at if at else ''}{' (copy, see list)' if s.get('copy') else ''}"
    )


o = [
    "# F11 scheme rules: check sheet",
    "",
    "Made from `frontend/data/schemes/schemes.json` by `scripts/schemes/build_review.py`. All texts were read on 24 December 2026.",
    "",
    "**Nobody has reviewed these rules yet.** Claude wrote them from the official texts. Please compare each rule with its quote and write yes or no in the last column.",
    "",
    "- *Rule as written* is what the program checks. A fact that is not known is never counted as yes or no.",
    "- *Our reading* marks places where the official text leaves room. Look at these first.",
    "- Four months after reading (24 April 2027) the pages stop giving a yes or no until the texts are read again. Four months, because farm orders come out season by season.",
    "- To check every quote against the saved texts on the build laptop: `python scripts/schemes/check_sources.py`.",
    "",
    "## Decisions only the owner can make",
    "",
    "1. **Annadata Sukhibhava** now has its rules, from G.O.Ms.No. 33 of 1 August 2025, downloaded from the state's order register at your request on 24 December 2026. Look first at three readings: the ₹20,000 pay limit for Group D staff is taken as monthly, unmarried adult children count as family, and a tenant with a booked crop but no tenant card is left to the office.",
    "2. **The Annadata Sukhibhava website** (annadathasukhibhava.ap.gov.in) is not linked. Search engines list gambling pages under that address, so it may have been tampered with. The front page itself looked normal.",
    "3. **Crop insurance last day.** The central rule says normally 15 December for Rabi. Newspapers say 31 December 2026 for paddy in AP. We could not open the state's order, so the page says the usual day has passed and to ask today.",
    "4. **Tenant card law** was read from the FAO (United Nations) scan of the AP Gazette, because India Code did not open the file. It is the only source outside a government site.",
    "5. **Help for a family after a farmer's suicide** (₹7 lakh, state budget paper) is left out on purpose. It should not sit in a list a farmer in distress browses. Decide if and how to show it.",
    "",
    "## Looked at and left out",
    "",
    "- **Agriculture Infrastructure Fund**: the guideline we read ends new loans in March 2026 and we found no official extension.",
    "- **Subsidised seed**: only a budget line; no rates or rules for Rabi 2026-27 that we could read.",
    "- **State farm machinery extras** (80% help reported by newspapers): no official text read.",
    "",
]

for s in schemes:
    o += [
        f"## {s['title']['en']}",
        "",
        f"`{s['id']}`. Official name: {s['name']}. {'Gives a result.' if s['mode'] == 'checked' else '**Information only, no result.** ' + s['why']['en']}",
        "",
    ]
    if s["versions"]:
        for v in s["versions"]:
            if len(s["versions"]) > 1:
                o += [f"**Rules from {v['from']}{' to ' + v['to'] if v['to'] else ''}**", ""]
            o += [
                "| Rule, as the farmer reads it | Rule as written | Official words | Correct? (yes / no, name, date) |",
                "|---|---|---|---|",
            ]
            for c in v["clauses"]:
                who = {"TENANT": "*Tenants only.* ", "OWNER": "*Owners only.* "}
                t = (
                    who.get((c.get("onlyFor") or [""])[0], "")
                    + c["text"]["en"]
                    + (f"<br>*Our reading:* {c['reading']['en']}" if c.get("reading") else "")
                )
                if c.get("open"):
                    t += f"<br>*Left to the office when:* `{rule(c['open']['when'])}`. {c['open']['text']['en']}"
                o.append(
                    f"| {cell(t)} | `{cell(rule(c['rule']))}` | {'<br>'.join(cite(x) for x in c['cites'])} | |"
                )
            o.append("")
    lines = (
        [("Gives", x) for x in s["gives"]]
        + [("Gives", x) for v in s["versions"] for x in v.get("gives", [])]
        + [("Rate", x) for x in s.get("rates", [])]
        + [("If this is you", x) for x in s["people"]]
        + [("Paper", x) for x in s["papers"]]
        + [("Where to go", x) for x in s["apply"]]
    )
    if s.get("caution"):
        lines.append(("Caution", {"text": s["caution"], "cites": [s["cautionCite"]]}))
    if s.get("daysCite"):
        lines.append(
            (
                "Usual last days",
                {
                    "text": {
                        "en": "; ".join(f"{d['season']['en']} {d['monthDay']}" for d in s["days"])
                    },
                    "cites": [s["daysCite"]],
                },
            )
        )
    o += ["| Part | What the page says | Official words | Correct? |", "|---|---|---|---|"]
    for k, x in lines:
        o.append(
            f"| {k} | {cell(x['text']['en'])}{' *(ended ' + x['ended'] + ')*' if x.get('ended') else ''} | {'<br>'.join(cite(c) for c in x['cites']) or 'None: our advice'} | |"
        )
    o.append("")
    if s["unread"]:
        o += ["Not found or not readable: " + " ".join(u["en"] for u in s["unread"]), ""]

o += [
    "## Texts read",
    "",
    "| Text | From | Dated | Read | sha256 of the file |",
    "|---|---|---|---|---|",
]
for k, s in src.items():
    o.append(
        f"| [{cell(s['title'])}]({s['url'].replace('(', '%28').replace(')', '%29').replace(' ', '%20')}) `{k}`{'<br>' + s['copy'] if s.get('copy') else ''} | {cell(s['publisher'])} | {s['date'] or 'no date on it'} | {s['readOn']} | `{s['sha256']}` |"
    )
OUT.write_text("\n".join(o) + "\n", "utf-8")
print(OUT, len(o), "lines")
