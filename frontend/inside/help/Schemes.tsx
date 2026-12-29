"use client";
/** Which government help may I get? One question at a time on the left; on the right every scheme's rules stand up, break or stay open as you answer. */
import { Banknote, ChevronRight, ClipboardList, HandCoins, Landmark, ShieldCheck, Tractor, Umbrella, UserRound, Wheat, type LucideIcon } from "lucide-react";
import { LayoutGroup, motion } from "motion/react";
import Link from "@/inside/Link";
import { useState } from "react";
import { Button, PageHead, Select, Tile, type Tint } from "@/inside/kit";
import { usePageControl } from "@/lib/assistant/store";
import { useSchemeBoard, type AnswerSheet } from "@/lib/data/schemes";
import { lt } from "@/lib/demo/types";
import { formatDate, formatShort } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { justClosed, questionQueue, type NextQuestion, type Outcome, type SchemeResult } from "@/lib/schemes/engine";
import { isUnsure, questionFor } from "@/lib/schemes/facts";
import type { HelpKind } from "@/lib/schemes/types";
import { useDemo } from "@/lib/store";
import { fill } from "../words";
import { Ask, FactsSheet, NoMore, useFactCount } from "./Question";
import { RuleLines, tally } from "./Rules";
import s from "./schemes.module.css";

export const KIND: Record<HelpKind, { icon: LucideIcon; tint: Tint }> = { cash: { icon: Banknote, tint: "blue" }, loan: { icon: HandCoins, tint: "amber" }, insurance: { icon: Umbrella, tint: "green" }, equipment: { icon: Tractor, tint: "plain" }, pension: { icon: ShieldCheck, tint: "blue" }, papers: { icon: ClipboardList, tint: "plain" }, selling: { icon: Wheat, tint: "green" } };
const GROUPS: { id: "meets" | "ask" | "no" | "info" | "recheck"; has: Outcome[] }[] = [{ id: "meets", has: ["meets"] }, { id: "ask", has: ["ask"] }, { id: "no", has: ["no"] }, { id: "recheck", has: ["recheck", "not-current"] }, { id: "info", has: ["info"] }];

/** The last-day warning that must stand next to a yes or an open question. */
export function useClosed(r: SchemeResult, today: string) {
  const { d, locale } = useI18n();
  const c = r.outcome === "no" ? null : justClosed(r.scheme, today);
  return c ? fill(d.inside.help.schemes.closed, { season: lt(c.season, locale), date: formatShort(c.date) }) : null;
}

/** Why a scheme stands where it stands, in one or two sentences. */
export function useWhy() {
  const { d, locale } = useI18n();
  const t = d.inside.help.schemes;
  return (r: SchemeResult, sheet: AnswerSheet, today: string) => {
    if (r.outcome === "meets") return r.clauses.length === 1 ? t.meetsOne : fill(t.meetsAll, { n: r.clauses.length });
    if (r.outcome === "no") return r.clauses.filter((c) => c.v === false && !c.sample).map((c) => lt(c.clause.no, locale)).join(" ");
    if (r.outcome !== "ask" || !Object.keys(sheet.answers).length) return lt(r.scheme.summary, locale);
    const next = questionQueue(sheet.answers, today, sheet.sample, r.scheme.id)[0];
    if (next) return `${t.nextAsk} ${lt(next.question.ask, locale)}`;
    const office = r.clauses.filter((c) => c.open).map((c) => lt(c.clause.text, locale));
    if (office.length) return office.join(" ");
    const unsure = [...new Set(r.missing.map(questionFor))].filter((q) => q && isUnsure(q, sheet.answers));
    return `${t.unsure} ${unsure.map((q) => lt(q!.ask, locale)).join(" ")}`;
  };
}

const move = { layout: { type: "spring", stiffness: 260, damping: 32, delay: 0.55 } } as const;

function Row({ r, at, sheet, today }: { r: SchemeResult; at: number; sheet: AnswerSheet; today: string }) {
  const { d, locale } = useI18n();
  const t = d.inside.help.schemes, l = t.lines;
  const why = useWhy()(r, sheet, today);
  const closed = useClosed(r, today);
  const ticked = useDemo((x) => x.checklist[r.scheme.id]?.length ?? 0);
  const n = tally(r.clauses);
  const k = KIND[r.scheme.kind];
  const words = r.outcome === "no" ? fill(n.no === 1 ? l.says : l.say, { n: n.no }) : fill(l.met1, { met: n.met, n: r.clauses.length });
  return (
    <motion.li layoutId={`scheme-${r.scheme.id}`} layout="position" transition={move} className={s.row} data-o={r.outcome}>
      <Link href={`/app/schemes/${r.scheme.id}`}>
        <Tile icon={k.icon} tint={k.tint} />
        <span className={s.what}><strong>{lt(r.scheme.title, locale)}</strong><small>{why}</small>{closed && <em>{closed}</em>}{r.scheme.papers.length > 0 && ticked > 0 && <small className={s.ready}>{fill(t.papersReady, { n: ticked, total: r.scheme.papers.length })}</small>}</span>
        {r.clauses.length > 0 ? <span className={s.count}><RuleLines rules={r.clauses} wait={at * 2} /><small>{words}</small></span> : <span className={s.count}><small>{l.read}</small></span>}
        <ChevronRight className={s.arrow} size={17} aria-hidden="true" />
      </Link>
    </motion.li>
  );
}

export function Schemes() {
  const { d } = useI18n();
  const t = d.inside.help.schemes;
  const { data, sheet, today } = useSchemeBoard();
  const { results, next } = data!;
  const [kind, setKind] = useState<HelpKind | "all">("all");
  const [facts, setFacts] = useState(false);
  const said = useFactCount(sheet);
  const kinds = [...new Set(results.map((r) => r.scheme.kind))];
  usePageControl("schemes", (patch) => {
    if (typeof patch.kind === "string") { const want = patch.kind.toLowerCase(); const hit = kinds.find((k) => k === want || t.kinds[k].toLowerCase().includes(want)); if (want === "all" || hit) setKind(hit ?? "all"); }
    if (patch.evaluate === true) document.getElementById("ask-now")?.focus();
  });
  const shown = results.filter((r) => kind === "all" || r.scheme.kind === kind);
  const count = (...o: Outcome[]) => results.filter((r) => o.includes(r.outcome)).length;
  const meets = count("meets"), ask = count("ask"), no = count("no"), stale = count("recheck", "not-current");
  const started = Object.keys(sheet.answers).length > 0;
  const checked = results.filter((r) => r.clauses.length);
  const title = !started ? t.title.start : meets ? (meets === 1 ? t.title.one : fill(t.title.some, { n: meets })) : stale ? t.title.stale : t.title.none;
  const note = !started ? fill(t.sub.start, { n: checked.length, rules: checked.reduce((a, r) => a + r.clauses.length, 0) }) : [ask ? (ask === 1 ? t.sub.askOne : fill(t.sub.ask, { n: ask })) : "", no ? (no === 1 ? t.sub.noOne : fill(t.sub.no, { n: no })) : ""].filter(Boolean).join(" ");
  const settles = ({ settles: a, touches: b }: NextQuestion) => (a.length ? (a.length === 1 ? t.q.settlesOne : fill(t.q.settles, { n: a.length })) : b.length === 1 ? t.q.helpsOne : fill(t.q.helps, { n: b.length }));
  const read = results.map((r) => r.readOn).sort()[0]!, due = results.map((r) => r.recheckOn).sort()[0]!;
  // the lines stand up from the top of the list to its foot, across the groups
  const place = GROUPS.flatMap((g) => shown.filter((r) => g.has.includes(r.outcome))).map((r) => r.scheme.id);
  return (
    <>
      <PageHead title={<span aria-live="polite">{title}</span>} note={`${note} ${t.sub.office}`}>{started && <Button icon={UserRound} aria-haspopup="dialog" onClick={() => setFacts(true)}>{t.answers.title}<span className={s.number1}>{said}</span></Button>}</PageHead>
      <div className={s.board}>
        <div className={s.left}>
          {next ? <Ask q={next.question} first={!started} note={settles(next)} sheet={sheet}><div className={s.sofar}><RuleLines rules={checked.flatMap((r) => r.clauses)} each={12} /><p>{fill(t.lines.all, tally(checked.flatMap((r) => r.clauses)))}</p></div></Ask> : <NoMore unsure={ask > 0} />}
        </div>
        <section className={s.sheet} aria-labelledby="every">
          <header><h2 id="every">{t.list}</h2><Select aria-label={t.kind} value={kind} onChange={(e) => setKind(e.target.value as HelpKind | "all")}><option value="all">{t.kinds.all}</option>{kinds.map((k) => <option key={k} value={k}>{t.kinds[k]}</option>)}</Select><p>{t.listNote}</p></header>
          <LayoutGroup>
            {GROUPS.map((g) => {
              const rows = shown.filter((r) => g.has.includes(r.outcome));
              return rows.length > 0 && (
                <section key={g.id} aria-labelledby={`group-${g.id}`} className={s.group}>
                  <motion.header layout="position" transition={move}><h3 id={`group-${g.id}`}>{t.groups[g.id]} <b>{rows.length}</b></h3><p>{t.groupNote[g.id]}</p></motion.header>
                  <ul>{rows.map((r) => <Row key={r.scheme.id} r={r} at={place.indexOf(r.scheme.id) + 1} sheet={sheet} today={today} />)}</ul>
                </section>
              );
            })}
          </LayoutGroup>
        </section>
      </div>
      {facts && <FactsSheet sheet={sheet} close={() => setFacts(false)} />}
      <p className={s.foot}><Landmark size={17} aria-hidden="true" /><span>{t.unreviewed} {fill(t.foot, { read: formatDate(read), due: formatDate(due) })}</span></p>
    </>
  );
}
