"use client";
/** The list page: which help may fit, the one question worth answering next, and why the rest does not fit. */
import Link from "next/link";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { fmt, useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatDate, formatShort } from "@/lib/format";
import { useSchemeBoard, type AnswerSheet } from "@/lib/data/schemes";
import { AnswerList } from "@/components/schemes/Answers";
import { OutcomeMark } from "@/components/schemes/bits";
import { QuestionCard } from "@/components/schemes/Question";
import { usePageControl } from "@/lib/assistant/store";
import { justClosed, questionQueue, type NextQuestion, type Outcome, type SchemeResult } from "@/lib/schemes/engine";
import { isUnsure, questionFor } from "@/lib/schemes/facts";
import type { HelpKind } from "@/lib/schemes/types";

/** the last-day warning that must stand next to a yes or an open question */
export function ClosedNote({ r, today }: { r: SchemeResult; today: string }) {
  const { d, locale } = useI18n();
  const c = r.outcome === "no" ? null : justClosed(r.scheme, today);
  return c ? <span className="sch-late">{fmt(d.schemes.closedShort, { season: lt(c.season, locale), date: formatShort(c.date, locale) })}</span> : null;
}

function Row({ r, sheet, today }: { r: SchemeResult; sheet: AnswerSheet; today: string }) {
  const { d, locale } = useI18n();
  const t = d.schemes;
  const { answers, sample } = sheet;
  let why = lt(r.scheme.summary, locale);
  if (r.outcome === "meets") why = r.clauses.length === 1 ? t.meetsOne : fmt(t.meetsRow, { n: r.clauses.length });
  if (r.outcome === "no") why = r.clauses.filter((c) => c.v === false && !c.sample).map((c) => lt(c.clause.no, locale)).join(" ");
  if (r.outcome === "ask") {
    const next = questionQueue(answers, today, sample, r.scheme.id)[0];
    const unsure = [...new Set(r.missing.map(questionFor))].filter((q) => q && isUnsure(q, answers));
    const office = r.clauses.filter((c) => c.open).map((c) => lt(c.clause.text, locale));
    why = next ? `${t.askRow} ${lt(next.question.ask, locale)}` : office.length ? office.join(" ") : `${t.unsureRow} ${unsure.map((q) => lt(q!.ask, locale)).join(" ")}`;
  }
  return (
    <li>
      <Link className="sch-row" href={`/app/schemes/${r.scheme.id}`}>
        <OutcomeMark outcome={r.outcome} />
        <span className="sch-row-t"><b>{lt(r.scheme.title, locale)}</b><span>{why}</span><ClosedNote r={r} today={today} /></span>
        <ChevronRight aria-hidden className="sch-go" />
      </Link>
    </li>
  );
}

const GROUPS: { id: keyof ReturnType<typeof useI18n>["d"]["schemes"]["groups"]; has: Outcome[] }[] = [
  { id: "meets", has: ["meets"] }, { id: "ask", has: ["ask"] }, { id: "no", has: ["no"] }, { id: "recheck", has: ["recheck", "not-current"] }, { id: "info", has: ["info"] },
];

export function SchemeBoard() {
  const { d, locale } = useI18n();
  const t = d.schemes;
  const { data, sheet, today } = useSchemeBoard();
  const { results, next } = data!;
  const [kind, setKind] = useState<HelpKind | "all">("all");
  const kinds = [...new Set(results.map((r) => r.scheme.kind))];
  usePageControl("schemes", (patch) => {
    if (typeof patch.kind === "string") {
      const want = patch.kind.toLowerCase();
      const hit = kinds.find((k) => k === want || t.kinds[k].toLowerCase().includes(want));
      if (want === "all" || hit) setKind(hit ?? "all");
    }
    if (patch.evaluate === true) document.getElementById("sch-q-h")?.focus();
  });

  const shown = results.filter((r) => kind === "all" || r.scheme.kind === kind);
  const count = (o: Outcome) => results.filter((r) => r.outcome === o).length;
  const meets = count("meets"), stale = count("recheck") + count("not-current");
  const unsure = results.some((r) => r.outcome === "ask");
  const note = ({ settles: s, touches: h }: NextQuestion) => (s.length ? (s.length === 1 ? t.q.settlesOne : fmt(t.q.settles, { n: s.length })) : h.length === 1 ? t.q.helpsOne : fmt(t.q.helps, { n: h.length }));
  return (
    <div className="wrap sch">
      <section className="sch-top" aria-live="polite">
        <p className="sch-lead">{meets ? (meets === 1 ? t.lead.one : fmt(t.lead.some, { n: meets })) : stale ? t.lead.stale : t.lead.none}</p>
        <p className="sch-sub">{[count("ask") ? fmt(t.leadSub.ask, { n: count("ask") }) : "", count("no") ? fmt(t.leadSub.no, { n: count("no") }) : "", t.leadSub.office].filter(Boolean).join(" ")}</p>
      </section>
      <div className="sch-cols">
        <div className="sch-main">
          {next
            ? <QuestionCard q={next.question} note={note(next)} sheet={sheet} titleId="sch-q-h" />
            : <p className="sch-done">{unsure ? t.q.doneUnsure : t.q.done}</p>}
          <div className="sch-kinds" role="group" aria-label={t.filter}>
            {(["all", ...kinds] as const).map((k) => <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{t.kinds[k]}</button>)}
          </div>
          {GROUPS.map((g) => {
            const rows = shown.filter((r) => g.has.includes(r.outcome));
            return rows.length === 0 ? null : (
              <section key={g.id} className="sch-group" aria-labelledby={`sch-g-${g.id}`}>
                <h2 id={`sch-g-${g.id}`} className="sch-h">{t.groups[g.id]} <span className="num">{rows.length}</span></h2>
                <p className="meta">{t.groupSub[g.id]}</p>
                <ul className="sch-list">{rows.map((r) => <Row key={r.scheme.id} r={r} sheet={sheet} today={today} />)}</ul>
              </section>
            );
          })}
        </div>
        <aside className="sch-side">
          <AnswerList sheet={sheet} />
          <div className="sch-foot">
            <p className="meta">{t.unreviewed}</p>
            <p className="meta">{fmt(t.foot, { read: formatDate(results.map((r) => r.readOn).sort()[0]!, locale), due: formatDate(results.map((r) => r.recheckOn).sort()[0]!, locale) })}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
