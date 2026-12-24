"use client";
/** One scheme: the result first, then rule by rule with the official words, papers, places and days. */
import Link from "next/link";
import { Check, CircleHelp, ExternalLink, Phone, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Notice } from "@/components/ui/primitives";
import { fmt, useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatDate, formatShort } from "@/lib/format";
import { useDemo } from "@/lib/store";
import { useScheme, type AnswerSheet, type SchemeView } from "@/lib/data/schemes";
import { ClosedNote } from "@/components/schemes/Board";
import { AnswerList } from "@/components/schemes/Answers";
import { OutcomeMark, SourcedLine, Sources } from "@/components/schemes/bits";
import { QuestionCard } from "@/components/schemes/Question";
import { usePageControl } from "@/lib/assistant/store";
import { answersBehind, contributionFor, daysBetween, ratesFor, usualDays, type ClauseResult } from "@/lib/schemes/engine";
import { isUnsure, questionFor } from "@/lib/schemes/facts";
import { isOfficial } from "@/lib/schemes/links";

function Rule({ c }: { c: ClauseResult }) {
  const { d, locale } = useI18n();
  const t = d.schemes;
  const v = c.sample ? null : c.v;
  const I = v === true ? Check : v === false ? X : CircleHelp;
  return (
    <li className="sch-rule" data-v={String(v)}>
      <I aria-hidden />
      <div>
        <p className="sch-rule-t">{lt(c.clause.text, locale)}<span className="sch-res">{c.sample ? t.ruleSample : t.ruleResult[String(v) as "true"]}</span></p>
        {v === false && <p className="sch-why">{lt(c.clause.no, locale)}{c.clause.fix && <> <b>{t.whatNow}</b> {lt(c.clause.fix, locale)}</>}</p>}
        <Sources cites={c.clause.cites} reading={c.clause.reading && lt(c.clause.reading, locale)} />
      </div>
    </li>
  );
}

function View({ view, sheet, today }: { view: SchemeView; sheet: AnswerSheet; today: string }) {
  const { d, locale } = useI18n();
  const t = d.schemes;
  const st = useDemo();
  const { result: r, queue } = view;
  const s = r.scheme;
  const checked = st.checklist[s.id] ?? [];
  const tick = (k: string) => st.set("checklist", { ...st.checklist, [s.id]: checked.includes(k) ? checked.filter((x) => x !== k) : [...checked, k] });
  usePageControl("scheme_detail", (patch) => { if (patch.evaluate === true) document.getElementById("sch-result")?.scrollIntoView({ block: "center" }); });

  const nos = r.clauses.filter((c) => c.v === false && !c.sample);
  const unsure = [...new Set(r.missing.map(questionFor))].filter((q) => q && isUnsure(q, sheet.answers));
  const next = queue[0];
  const days = usualDays(s, today);
  const pay = contributionFor(s, sheet.answers);
  const rates = ratesFor(s, sheet.answers);
  const behind = answersBehind(s, today, sheet.answers);
  let say = "";
  if (r.outcome === "meets") say = `${r.clauses.length === 1 ? t.meetsOne : fmt(t.meetsRow, { n: r.clauses.length })} ${t.groupSub.meets}`;
  if (r.outcome === "no") say = nos.map((c) => lt(c.clause.no, locale)).join(" ");
  const office = r.clauses.filter((c) => c.open).map((c) => lt(c.clause.text, locale));
  if (r.outcome === "ask") say = !next && office.length ? office.join(" ") : next || !unsure.length ? t.groupSub.ask : `${t.unsureRow} ${unsure.map((q) => lt(q!.ask, locale)).join(" ")}`;
  if (r.outcome === "info") say = lt(s.why, locale);
  if (r.outcome === "recheck" || r.outcome === "not-current") say = t.groupSub.recheck;

  return (
    <>
      <PageHeader title={lt(s.title, locale)} intro={lt(s.summary, locale)} />
      <div className="wrap sch">
        <section id="sch-result" className="sch-result" data-o={r.outcome} aria-live="polite">
          <OutcomeMark outcome={r.outcome} />
          <div>
            <p className="sch-lead">{r.outcome === "no" && nos.length > 1 ? fmt(t.outcomeMany, { n: nos.length }) : t.outcome[r.outcome]}</p>
            <p className="sch-sub">{say}</p>
            {r.outcome === "meets" && s.caution && <div className="sch-caution"><p>{lt(s.caution, locale)}</p>{s.cautionCite && <Sources cites={[s.cautionCite]} />}</div>}
            <ClosedNote r={r} today={today} />
          </div>
        </section>

        <div className="sch-cols">
          <div className="sch-main">
            {r.outcome === "ask" && next && <QuestionCard q={next.question} sheet={sheet} titleId="sch-q-h" />}

            <section className="sch-block" aria-labelledby="sch-gives">
              <h2 id="sch-gives" className="sch-h">{t.gives}</h2>
              {[...s.gives, ...(r.version?.gives ?? [])].map((g, i) => <SourcedLine key={i} line={g} />)}
              {rates.length > 0 && <div className="sch-rates"><p className="meta">{rates.length === 1 ? t.rate : t.rateBoth}</p>{rates.map((x, i) => <SourcedLine key={i} line={x} />)}</div>}
              {pay !== null && s.contributionByAge && <div className="sch-line"><p>{fmt(t.yourAge, { age: String(sheet.answers.farmer_age_years), rs: `₹${pay}` })}</p><Sources cites={[s.contributionByAge.cite]} /></div>}
            </section>

            {r.clauses.length > 0 && (
              <section className="sch-block" aria-labelledby="sch-rules">
                <h2 id="sch-rules" className="sch-h">{t.rules}</h2>
                <p className="meta">{t.rulesSub}</p>
                <ul className="sch-rules">{r.clauses.map((c) => <Rule key={c.clause.id} c={c} />)}</ul>
                {r.next && <Notice tone="info" title={fmt(t.newRules, { date: formatDate(r.next.from, locale) })} />}
              </section>
            )}

            {s.people.length > 0 && (
              <section className="sch-block" aria-labelledby="sch-people">
                <h2 id="sch-people" className="sch-h">{t.people}</h2>
                {s.people.map((p) => <SourcedLine key={p.who} line={p} tag={t.who[p.who as "tenant"]} />)}
              </section>
            )}

            {(s.unread.length > 0 || s.unreadCites) && (
              <section className="sch-block" aria-labelledby="sch-unread">
                <h2 id="sch-unread" className="sch-h">{t.unread}</h2>
                <ul className="sch-unread">{s.unread.map((u, i) => <li key={i}>{lt(u, locale)}</li>)}</ul>
                {s.unreadCites && <Sources cites={s.unreadCites} />}
              </section>
            )}
          </div>

          <aside className="sch-side">
            {s.mode === "checked" && (
              <section className="sch-block" aria-labelledby="sch-papers">
                <h2 id="sch-papers" className="sch-h">{t.papers}</h2>
                {s.papers.length === 0 ? <p>{t.papersNone}</p> : (
                  <>
                    <p className="meta">{t.papersSub} <span className="num" role="status">{fmt(t.papersReady, { n: s.papers.filter((_, i) => checked.includes(String(i))).length, total: s.papers.length })}</span></p>
                    <ul className="sch-papers">
                      {s.papers.map((p, i) => <li key={i}><label className="check"><input type="checkbox" checked={checked.includes(String(i))} onChange={() => tick(String(i))} /><span>{lt(p.text, locale)}</span></label><Sources cites={p.cites} /></li>)}
                    </ul>
                  </>
                )}
              </section>
            )}
            <section className="sch-block" aria-labelledby="sch-where">
              <h2 id="sch-where" className="sch-h">{t.where}</h2>
              {s.apply.map((a, i) => <SourcedLine key={i} line={a} />)}
              {s.helpline && <p><a className="btn btn-secondary btn-sm" href={`tel:${s.helpline.number}`}><Phone aria-hidden />{t.call} <span className="num">{s.helpline.number}</span></a> <span className="meta">{lt(s.helpline.text, locale)}</span></p>}
              {s.links.filter((l) => isOfficial(l.url)).map((l) => <p key={l.url}><a className="link" href={l.url} target="_blank" rel="noopener noreferrer">{lt(l.label, locale)}<ExternalLink aria-hidden /></a></p>)}
            </section>
            {days && (
              <section className="sch-block" aria-labelledby="sch-days">
                <h2 id="sch-days" className="sch-h">{t.days}</h2>
                <p>{fmt(t.dayPassed, { season: lt(days.last.season, locale), date: formatShort(days.last.date, locale), n: daysBetween(days.last.date, today) })}</p>
                <p>{fmt(days.next.date === today ? t.dayToday : t.dayNext, { season: lt(days.next.season, locale), date: formatShort(days.next.date, locale), n: daysBetween(today, days.next.date) })}</p>
                <p className="meta">{t.daysSub}</p>
                {s.daysCite && <Sources cites={[s.daysCite]} />}
              </section>
            )}
            {behind.length > 0 && <AnswerList sheet={sheet} only={behind} />}
            <div className="sch-foot">
              <p className="meta">{t.official}: {s.name}. {t.runBy}: {lt(s.runBy, locale)}.</p>
              <p className="meta">{t.unreviewed}</p>
              <p className="meta">{fmt(t.foot, { read: formatDate(r.readOn, locale), due: formatDate(r.recheckOn, locale) })}</p>
              <p><Link className="link" href="/app/schemes">{t.allSchemes}</Link></p>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}

/** `id` was already checked by the page */
export function SchemeDetail({ id }: { id: string }) {
  const { data, sheet, today } = useScheme(id);
  return data ? <View view={data} sheet={sheet} today={today} /> : null;
}
