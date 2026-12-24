"use client";
/** The outlook for one mandi: a plain verdict, the likely ranges, how often such ranges were right, what is not known. */
import { useState } from "react";
import { ChartTable } from "@/components/data/charts";
import { useMandiSeries, useOutlook } from "@/lib/data/forecast";
import { direction, inTens, needsMovedNote, type MandiSeries, type Outlook, type OutlookPoint } from "@/lib/forecast/types";
import { REPORTS_NEEDED } from "@/lib/forecast/rules";
import { formatDate, formatMoney, formatShort, type Paise } from "@/lib/format";
import { fmt, useI18n } from "@/lib/i18n";
import { OutlookChart } from "./OutlookChart";

type Row = MandiSeries["series"][number];
const word = (id: string | null) => id?.split(".").at(-1)?.replaceAll("-", " ") ?? "";
/** "Dry chillies · Teja · FAQ": a variety that repeats the crop's name is left out */
function seriesName(s: { crop: string; variety: string | null; grade: string | null }): string {
  const crop = word(s.crop), variety = word(s.variety), grade = word(s.grade);
  const parts = [crop, variety !== crop ? variety : "", grade].filter(Boolean);
  return parts.map((p) => (p === "faq" ? "FAQ" : p.charAt(0).toUpperCase() + p.slice(1))).join(" · ");
}
const idOf = (s: { crop: string; variety: string | null; grade: string | null }) => JSON.stringify([s.crop, s.variety, s.grade]);
const same = (id: string | null, filter: string) => !filter || (id ?? "Unspecified") === filter || word(id).replace(/ /g, "") === filter.toLowerCase().replace(/[^a-z0-9]/g, "");

export function PriceOutlook({ market, crop = "", variety = "", grade = "" }: { market: string; crop?: string; variety?: string; grade?: string }) {
  const { d } = useI18n();
  const t = d.outlook;
  const list = useMandiSeries(market);
  const [picked, setPicked] = useState<string | null>(null);
  const rows = (list.data?.series ?? []).filter((s) => same(s.crop, crop) && same(s.variety, variety) && same(s.grade, grade));
  const row: Row | undefined = rows.find((s) => idOf(s) === picked) ?? rows[0];
  const answer = useOutlook(row ? { market, crop: row.crop, variety: row.variety, grade: row.grade } : null);

  return (
    <section className="surface surface-pad ol" aria-labelledby="ol-h">
      <div className="ol-top">
        <h2 id="ol-h" className="ol-h">{t.title}</h2>
        {rows.length > 1 && row && (
          <label className="fld ol-pick"><span className="label">{t.pick}</span>
            <select className="select" value={idOf(row)} onChange={(e) => setPicked(e.target.value)}>
              {rows.map((s) => <option key={idOf(s)} value={idOf(s)}>{seriesName(s)}</option>)}
            </select>
          </label>
        )}
        {rows.length === 1 && row && <p className="meta ol-one">{seriesName(row)}</p>}
      </div>
      <div aria-live="polite">
        {list.status === "error" && !list.data ? <Refusal title={t.failed} body={t.failedBody} onRetry={list.reload} />
          : !list.data ? <p className="meta">{t.loading}</p>
            : !row ? <NoSeries reading={list.data.reading} unread={list.data.unread.length} />
              : answer.status === "error" && !answer.data ? <Refusal title={t.failed} body={t.failedBody} onRetry={answer.reload} />
                : !answer.data ? <p className="meta">{t.loading}</p>
                  : <Answer o={answer.data} />}
      </div>
    </section>
  );
}

/** a mandi without a followed price: said to be silent only when every day has been read */
function NoSeries({ reading, unread }: { reading: boolean; unread: number }) {
  const t = useI18n().d.outlook;
  if (!unread) return <Refusal title={t.none} body={t.noneBody} />;
  return reading ? <Refusal title={t.checking} body={t.checkingBody} /> : <Refusal title={t.refuse["not-read"].title} body={t.refuse["not-read"].body} />;
}

function Refusal({ title, body, onRetry }: { title: string; body: string; onRetry?: () => void }) {
  const { d } = useI18n();
  return <div className="ol-no"><p className="ol-say">{title}</p><p>{body}</p>
    {onRetry && <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>{d.outlook.retry}</button>}</div>;
}

function Answer({ o }: { o: Outlook }) {
  const { d, locale } = useI18n();
  const t = d.outlook;
  const lastLine = o.last && fmt(t.lastUsed, { price: formatMoney(o.last.modal as Paise, locale), date: formatDate(o.last.date, locale) });
  const missing = o.unread.length > 0 && fmt(o.unread.length === 1 ? t.unreadOne : t.unreadMany, { n: o.unread.length, date: formatShort(o.unread.at(-1)!, locale) });
  if (o.status !== "ok" || !o.last || !o.points.length) {
    const why = o.status === "ok" ? "not-tested" : o.status;
    const body = fmt(t.refuse[why].body, { ...REPORTS_NEEDED, n28: o.reports.last28, n90: o.reports.last90 });
    return <Refusal title={t.refuse[why].title} body={[body, lastLine, missing].filter(Boolean).join(" ")} />;
  }
  const last = o.last.modal, points = o.points.map((p) => ({ ...p, ...inTens(p) }));
  const main = points.find((p) => p.days === 7) ?? points.at(-1)!, far = points.at(-1)!;
  const shown = [...new Set([main, far])];
  const money = (v: number) => formatMoney(v as Paise, locale);
  const how = (p: OutlookPoint) => t.method[p.method];
  return (
    <>
      <p className="ol-say">{fmt(t.say[direction(o.points.find((p) => p.days === main.days)!, last)], { days: main.days })}</p>
      <dl className="ol-ranges">
        {shown.map((p) => <div key={p.days}>
          <dt>{fmt(t.by, { date: formatDate(p.date, locale) })}</dt>
          <dd><b className="num">{fmt(t.range, { low: money(p.low), high: money(p.high) })}</b> <span className="ol-per">{t.perQuintal}</span></dd>
          <dd className="meta">{fmt(t.right, { n: Math.round(p.covered * 100), days: p.days })}</dd>
        </div>)}
      </dl>
      <ChartTable title={t.chartTitle} summary={fmt(t.chartSummary, { n: o.history.length, date: formatDate(o.last.date, locale), low: money(far.low), high: money(far.high), end: formatDate(far.date, locale) })}
        chart={<OutlookChart outlook={o} />}
        table={<div className="ol-tables">
          <table className="table"><caption className="sr-only">{t.tableRange}</caption>
            <thead><tr><th scope="col">{t.colDay}</th><th scope="col" className="r">{t.colLow}</th><th scope="col" className="r ol-wide">{t.colMid}</th><th scope="col" className="r">{t.colHigh}</th><th scope="col" className="r">{t.colRight}</th><th scope="col" className="ol-wide">{t.colHow}</th></tr></thead>
            <tbody>{points.map((p) => <tr key={p.days}><th scope="row">{formatShort(p.date, locale)}</th><td className="r num">{money(p.low)}</td><td className="r num ol-wide">{money(p.mid)}</td><td className="r num">{money(p.high)}</td><td className="r num">{fmt(t.outOf, { n: Math.round(p.covered * 100) })}</td><td className="ol-wide">{how(p)}</td></tr>)}</tbody></table>
          <table className="table"><caption>{t.tableReported}</caption>
            <thead><tr><th scope="col">{t.colDay}</th><th scope="col" className="r">{t.colReported}</th></tr></thead>
            <tbody>{[...o.history].reverse().slice(0, 30).map((p) => <tr key={p.date}><th scope="row">{formatShort(p.date, locale)}</th><td className="r num">{money(p.modal)}</td></tr>)}</tbody></table>
        </div>} />
      <ul className="ol-facts">
        <li>{lastLine}{missing && <> {missing}</>}</li>
        {needsMovedNote(main) && <li>{fmt(t.whenMoved, { n: Math.round(main.same * 100), m: Math.round(main.moved * 100) })}</li>}
        <li>{main.method === "MODEL" ? t.howModel : fmt(t.howSimple, { rule: how(main).toLowerCase() })} {fmt(t.testedOn, { from: formatDate(o.tested.from, locale), to: formatDate(o.tested.to, locale), n: main.checked.toLocaleString("en-IN") })}</li>
        <li>{t.cannotKnow}</li>
        <li>{t.notOffer}</li>
      </ul>
      <p className="meta">{fmt(t.source, { source: o.source })}</p>
    </>
  );
}
