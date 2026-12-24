"use client";
/** Small shared pieces: the result mark, a line of text with its source, and the source itself. */
import { Check, CircleHelp, Clock3, ExternalLink, Info, X, type LucideIcon } from "lucide-react";
import { fmt, useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatDate } from "@/lib/format";
import { SOURCES, type Outcome } from "@/lib/schemes/engine";
import { isOfficial } from "@/lib/schemes/links";
import type { Cite, Line } from "@/lib/schemes/types";

const MARK: Record<Outcome, LucideIcon> = { meets: Check, no: X, ask: CircleHelp, info: Info, recheck: Clock3, "not-current": Clock3 };
export function OutcomeMark({ outcome }: { outcome: Outcome }) {
  const I = MARK[outcome];
  return <span className="sch-mark" data-o={outcome} aria-hidden><I /></span>;
}

/** official dates in the data are a year, a year and month, or a full day */
function useDocDate() {
  const { locale } = useI18n();
  return (s: string | null) => (!s ? null : s.length === 10 ? formatDate(s, locale) : s.length === 7 ? new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${s}-01`)) : s);
}

export function Sources({ cites, reading }: { cites: Cite[]; reading?: string }) {
  const { d, locale } = useI18n();
  const t = d.schemes.src;
  const docDate = useDocDate();
  if (!cites.length) return null;
  return (
    <details className="sch-src">
      <summary>{cites.length === 1 ? t.open : fmt(t.many, { n: cites.length })}</summary>
      <div className="sch-src-in">
        {reading && <p className="sch-reading"><b>{d.schemes.reading}</b> {reading}</p>}
        <ul>
          {cites.map((c, i) => {
            const s = SOURCES[c.source]!;
            const href = c.page && !s.url.includes("#") ? `${s.url}#page=${c.page}` : s.url;
            return (
              <li key={i}>
                <q>{c.quote}</q>
                <span className="meta">
                  {s.title}, {s.publisher}
                  {s.date && <>, {t.date} <span className="num">{docDate(s.date)}</span></>}
                  {c.page ? <>, {t.page} <span className="num">{c.page}</span></> : null}
                  {c.where && <>, {c.where}</>}. {t.read} <span className="num">{formatDate(s.readOn, locale)}</span>.
                  {s.copy && <> {t.copy} {s.copy}.</>}
                </span>
                {isOfficial(s.url) && <a className="link" href={href} target="_blank" rel="noopener noreferrer">{t.link}<ExternalLink aria-hidden /></a>}
              </li>
            );
          })}
        </ul>
      </div>
    </details>
  );
}

/** One sentence with its source. A sentence with no source is our advice, and says so. */
export function SourcedLine({ line, tag }: { line: Line; tag?: string }) {
  const { d, locale } = useI18n();
  return (
    <div className="sch-line" data-ended={line.ended ? "" : undefined}>
      <p>{tag && <b>{tag}. </b>}{lt(line.text, locale)}</p>
      {line.ended && <p className="sch-ended">{fmt(d.schemes.ended, { date: formatDate(line.ended, locale) })}</p>}
      {line.cites.length ? <Sources cites={line.cites} /> : <p className="meta">{d.schemes.advice}</p>}
    </div>
  );
}
