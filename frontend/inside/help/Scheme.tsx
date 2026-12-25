"use client";
/** One scheme: where you stand first, the next question beside it, then the official sheet where each rule ticks, crosses or stays open. */
import { ChevronRight, CircleHelp, ExternalLink, Info, Phone, Share2 } from "lucide-react";
import { useState } from "react";
import { Badge, Button, ButtonLink, Facts, kit, Note, PageHead, Panel, say, Tick, useSeen } from "@/inside/kit";
import { usePageControl } from "@/lib/assistant/store";
import { useScheme, type AnswerSheet, type SchemeView } from "@/lib/data/schemes";
import { lt } from "@/lib/demo/types";
import { formatDate, formatShort } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { contributionFor, daysBetween, factsIn, ratesFor, usualDays, type ClauseResult } from "@/lib/schemes/engine";
import { applies, isAnswered, QUESTIONS } from "@/lib/schemes/facts";
import { isOfficial } from "@/lib/schemes/links";
import type { Question } from "@/lib/schemes/types";
import { useDemo } from "@/lib/store";
import { fill } from "../words";
import { Source, Told } from "./Cites";
import { Ask, AskSheet } from "./Question";
import { Box, RuleLines, stateOf, tally } from "./Rules";
import { useClosed, useWhy } from "./Schemes";
import s from "./schemes.module.css";

/** The question behind a rule: the one still open, or else the one that was answered. */
const behindRule = (c: ClauseResult, sheet: AnswerSheet): Question | undefined => {
  const used = factsIn(c.clause.rule);
  const all = QUESTIONS.filter((q) => applies(q, sheet.answers) && q.facts.some((f) => used.includes(f)));
  const said = all.find((q) => isAnswered(q, sheet.answers));
  if (stateOf(c) !== "open" && said) return said;
  return all.find((q) => !isAnswered(q, sheet.answers)) ?? all.find((q) => q.facts.some((f) => c.missing.includes(f))) ?? all[0];
};

function Rule({ c, i, sheet, ask }: { c: ClauseResult; i: number; sheet: AnswerSheet; ask: (q: Question, from: string) => void }) {
  const { d, locale } = useI18n();
  const t = d.inside.help.schemes;
  const v = stateOf(c), text = lt(c.clause.text, locale), id = `rule-${c.clause.id}`;
  const q = behindRule(c, sheet);
  const word = c.sample ? t.ruleSample : v === "met" ? t.lines.met : v === "no" ? t.lines.no : t.lines.open;
  return (
    <li className={s.rule} data-v={v}>
      <button id={id} type="button" disabled={!q} aria-haspopup="dialog" onClick={() => q && ask(q, id)}>
        <Box key={v} v={v} i={i} />
        <span><strong>{text}</strong><small data-v={v}>{word}</small></span>
        {q && <span className={s.change}>{isAnswered(q, sheet.answers) ? t.answers.change : t.q.answer}<ChevronRight size={15} aria-hidden="true" /></span>}
      </button>
      {v === "no" && <p className={s.reason}>{lt(c.clause.no, locale)}{c.clause.fix && <> <strong>{t.whatNow}</strong> {lt(c.clause.fix, locale)}</>}</p>}
      <Source cites={c.clause.cites} about={text} reading={c.clause.reading && lt(c.clause.reading, locale)} />
    </li>
  );
}

function Page({ view, sheet, today }: { view: SchemeView; sheet: AnswerSheet; today: string }) {
  const { d, locale } = useI18n();
  const t = d.inside.help.schemes;
  const { result: r, queue } = view;
  const m = r.scheme;
  const checklist = useDemo((x) => x.checklist);
  const set = useDemo((x) => x.set);
  const have = checklist[m.id] ?? [];
  const [ask, setAsk] = useState<{ q: Question; from: string } | null>(null);
  const [ref, seen] = useSeen();
  usePageControl("scheme_detail", (patch) => { if (patch.evaluate === true) document.getElementById("result")?.scrollIntoView({ block: "center" }); });
  const why = useWhy()(r, sheet, today);
  const closed = useClosed(r, today);
  const next = queue[0], n = tally(r.clauses), days = usualDays(m, today), pay = contributionFor(m, sheet.answers), rates = ratesFor(m, sheet.answers);
  const office = r.outcome === "ask" && !next && r.clauses.some((c) => c.open);
  const verdict = r.outcome === "no" && n.no > 1 ? fill(t.outcomeMany, { n: n.no }) : office ? t.outcomeOffice : t.outcome[r.outcome];
  const reason = r.outcome === "info" ? lt(m.why, locale) : r.outcome === "recheck" || r.outcome === "not-current" ? t.groupNote.recheck : r.outcome === "ask" && next ? (queue.length === 1 ? t.leftOne : fill(t.left, { n: queue.length })) : r.outcome === "meets" ? `${why} ${t.groupNote.meets}` : why;
  const links = m.links.filter((l) => isOfficial(l.url));
  const tick = (k: string, on: boolean) => { set("checklist", { ...checklist, [m.id]: on ? [...have, k] : have.filter((x) => x !== k) }); say(t.ticked); };
  const ready = m.papers.filter((_, i) => have.includes(String(i))).length;
  const fix = r.outcome === "no" ? r.clauses.find((c) => c.v === false && !c.sample && c.clause.fix)?.clause.fix : undefined;
  const share = async () => {
    const text = fill(t.shareText, { name: lt(m.title, locale), papers: m.papers.map((p) => `- ${lt(p.text, locale)}`).join("\n"), where: m.apply.map((p) => `- ${lt(p.text, locale)}`).join("\n") });
    try { if (navigator.share) await navigator.share({ title: lt(m.title, locale), text }); else { await navigator.clipboard.writeText(text); say(t.copied); } } catch (e) { if ((e as Error).name !== "AbortError") say(t.noShare); }
  };
  const gives = [...m.gives, ...(r.version?.gives ?? [])];
  return (
    <>
      <PageHead back={{ href: "/app/schemes", label: t.back }} title={lt(m.title, locale)} note={lt(m.summary, locale)} />
      <section id="result" className={s.stand} data-o={r.outcome} aria-live="polite">
        <div className={s.verdict}>
          <p className={s.kicker}>{r.outcome === "info" ? t.outcome.info : Object.keys(sheet.answers).length ? t.soFar : t.noAnswers}</p>
          <h2>{r.outcome === "info" ? t.why : verdict}</h2>
          <p>{reason}</p>
          {r.outcome === "meets" && m.caution && <Note tone="warn" icon={Info}><p>{lt(m.caution, locale)}</p>{m.cautionCite && <Source cites={[m.cautionCite]} about={lt(m.caution, locale)} />}</Note>}
          {closed && <Note tone="warn" icon={Info}>{closed}</Note>}
          {r.clauses.length > 0 && <div className={s.big}><RuleLines rules={r.clauses} size="l" /><p>{(["met", "no", "open"] as const).filter((k) => n[k]).map((k) => <span key={k} data-v={k}><b>{n[k]}</b> {t.lines[k].toLowerCase()}</span>)}</p></div>}
          {r.outcome === "ask" && next && gives[0] && <div className={s.worth}><h3>{t.gives}</h3><p>{lt(gives[0].text, locale)}</p></div>}
        </div>
        {r.outcome === "ask" && next ? <Ask q={next.question} sheet={sheet} /> : (
          <div className={s.now}>
            <h3>{t.now}</h3>
            <p>{fix ? lt(fix, locale) : r.outcome === "no" ? t.nowNo : lt(m.apply[0]?.text, locale)}</p>
            <div className={s.links}>{r.outcome === "no" ? <ButtonLink href="/app/schemes" look="main">{t.others}</ButtonLink> : links[0] && <ButtonLink href={links[0].url} target="_blank" rel="noopener noreferrer" look="main" icon={ExternalLink}>{lt(links[0].label, locale)}</ButtonLink>}{m.helpline && <a className={s.phone} href={`tel:${m.helpline.number}`}><Phone size={18} aria-hidden="true" />{fill(t.call, { n: m.helpline.number })}</a>}</div>
          </div>
        )}
      </section>

      <div className={s.cols}>
        <div className={kit.stack}>
          {r.clauses.length > 0 && (
            <section ref={ref} className={s.paper} data-seen={seen || undefined} aria-labelledby="rules">
              <header><div><h2 id="rules">{t.rules}</h2><p>{t.rulesNote}</p></div><dl><div><dt>{t.runBy}</dt><dd>{lt(m.runBy, locale)}</dd></div><div><dt>{t.readOn}</dt><dd>{formatDate(r.readOn)}</dd></div></dl></header>
              <ol>{r.clauses.map((c, i) => <Rule key={c.clause.id} c={c} i={i} sheet={sheet} ask={(q, from) => setAsk({ q, from })} />)}</ol>
              <p className={s.unchecked}><Info size={16} aria-hidden="true" />{t.unreviewed}</p>
              {r.next && <Note tone="info" icon={Info}>{fill(t.newRules, { date: formatDate(r.next.from) })}</Note>}
            </section>
          )}
          {gives.length + rates.length > 0 && <Panel id="gives" title={t.gives}>
            {gives.map((g, i) => <Told key={i} line={g} />)}
            {rates.length > 0 && <><h3 className={s.mini}>{rates.length === 1 ? t.rate : t.rateBoth}</h3>{rates.map((x, i) => <Told key={i} line={x} />)}</>}
            {pay !== null && m.contributionByAge && <div className={s.told}><p>{fill(t.yourAge, { age: String(sheet.answers.farmer_age_years), rs: `₹${pay}` })}</p><Source cites={[m.contributionByAge.cite]} about={t.gives} /></div>}
          </Panel>}
          {m.people.length > 0 && <Panel id="people" title={t.people}>{m.people.map((p) => <Told key={p.who} line={p} tag={t.who[p.who]} />)}</Panel>}
        </div>
        <div className={kit.stack}>
          {m.mode === "checked" && (
            <Panel id="papers" title={t.papers} note={m.papers.length ? (ready === m.papers.length ? fill(t.papersDone, { total: ready }) : fill(t.papersNote, { n: ready, total: m.papers.length })) : t.papersNone}>
              {m.papers.length > 0 && <><ul className={s.papers}>{m.papers.map((p, i) => <li key={i}><Tick label={lt(p.text, locale)} on={have.includes(String(i))} set={(on) => tick(String(i), on)} /><Source cites={p.cites} about={lt(p.text, locale)} /></li>)}</ul><Button icon={Share2} onClick={share}>{t.share}</Button></>}
            </Panel>
          )}
          <Panel id="where" title={t.where}>
            <ol className={s.where}>{m.apply.map((a, i) => <li key={i}><Told line={a} /></li>)}</ol>
            <div className={s.links}>
              {m.helpline && <><a className={s.phone} href={`tel:${m.helpline.number}`}><Phone size={18} aria-hidden="true" />{fill(t.call, { n: m.helpline.number })}</a></>}
              {links.map((l) => <ButtonLink key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" icon={ExternalLink}>{lt(l.label, locale)}</ButtonLink>)}
            </div>
          </Panel>
          {days && (
            <Panel id="days" title={t.days} note={t.daysNote}>
              <ul className={s.days}>{[days.last, days.next].map((x, i) => { const left = daysBetween(today, x.date); return <li key={x.date}><span><strong>{formatShort(x.date)}</strong><small>{lt(x.season, locale)}</small></span><Badge tone={i === 0 ? "plain" : left <= 21 ? "warn" : "good"}>{i === 0 ? fill(t.dayGone, { n: -left }) : left === 0 ? t.dayToday : fill(t.dayLeft, { n: left })}</Badge></li>; })}</ul>
              {m.daysCite && <Source cites={[m.daysCite]} about={t.days} />}
            </Panel>
          )}
          {(m.unread.length > 0 || m.unreadCites) && <Panel id="unread" title={t.unread}><ul className={s.unread}>{m.unread.map((u, i) => <li key={i}><CircleHelp size={17} aria-hidden="true" /><span>{lt(u, locale)}</span></li>)}</ul>{m.unreadCites && <Source cites={m.unreadCites} about={t.unread} />}</Panel>}
          <Panel id="about" title={t.about}><Facts rows={[[t.official, m.name], [t.runBy, lt(m.runBy, locale)], [t.readOn, formatDate(r.readOn)], [t.readAgain, formatDate(r.recheckOn)]]} />{r.clauses.length === 0 && <p className={s.unchecked}><Info size={16} aria-hidden="true" />{t.unreviewed}</p>}</Panel>
        </div>
      </div>
      {ask && <AskSheet q={ask.q} from={ask.from} sheet={sheet} close={() => setAsk(null)} />}
    </>
  );
}

/** `id` was already checked by the page. */
export function Scheme({ id }: { id: string }) {
  const { data, sheet, today } = useScheme(id);
  return data ? <Page view={data} sheet={sheet} today={today} /> : null;
}
