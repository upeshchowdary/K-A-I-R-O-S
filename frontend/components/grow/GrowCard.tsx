"use client";
/** One suggestion: what it is, where it comes from, why it fits this field, and how to do it. */
import Link from "next/link";
import { useId, useState } from "react";
import {
  ArrowDownToLine, Ban, Check, ChevronDown, Columns3, ExternalLink, Fish, Globe, Network, Repeat2, Square, Target, TriangleExclamationPoint, Wrench, type LucideIcon,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { lt } from "@/lib/demo/types";
import { formatDate } from "@/lib/format";
import { CROPS } from "@/lib/grow/crops";
import type { Effect, Practice, Reason, Suggestion, When } from "@/lib/grow/types";
import { FieldDiagram } from "./FieldDiagram";

const KIND_ICON: Record<Practice["kind"], LucideIcon> = {
  intercrop: Columns3, relay: ArrowDownToLine, border: Square, trap: Target, integration: Fish, method: Wrench, system: Network, adapted: Repeat2,
};
const fill = (s: string, vals: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vals[k] ?? ""));

export function WhenChip({ when }: { when: When }) {
  const { d, locale } = useI18n();
  const t = d.grow.when;
  const text = when.kind === "now" ? (when.until ? fill(t.nowUntil, { date: formatDate(when.until, locale) }) : t.now)
    : when.kind === "soon" ? fill(t.soon, { date: formatDate(when.from, locale) })
    : when.kind === "next" ? fill(t.next, { date: formatDate(when.from, locale) }) : t.missed;
  return <span className="gw-when" data-kind={when.kind}>{text}</span>;
}

export function Reasons({ items }: { items: Reason[] }) {
  const { locale } = useI18n();
  if (!items.length) return null;
  return (
    <ul className="gw-reasons">
      {items.map((r, i) => {
        const Icon = r.tone === "plus" ? Check : r.tone === "stop" ? Ban : TriangleExclamationPoint;
        return <li key={i} data-tone={r.tone}><Icon aria-hidden width={16} height={16} /><span>{lt(r.text, locale)}</span></li>;
      })}
    </ul>
  );
}

function Changes({ p }: { p: Practice }) {
  const { d } = useI18n();
  const t = d.grow;
  const keys = ["yield", "extra", "cost", "labour", "water", "risk"] as const;
  return (
    <dl className="gw-changes">
      {keys.map((k) => {
        const v: Effect = p.changes[k];
        const word = v > 0 ? t.dir[k].up : v < 0 ? t.dir[k].down : t.dir[k].same;
        return (
          <div key={k} className="gw-change">
            <dt>{t.change[k]}</dt>
            <dd>
              <span className="gw-scale" data-v={v} aria-hidden>{[-2, -1, 0, 1, 2].map((x) => <i key={x} data-on={(v > 0 && x > 0 && x <= v) || (v < 0 && x < 0 && x >= v) || (v === 0 && x === 0) || undefined} data-x={x} />)}</span>
              <span className="gw-word">{word}</span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function GrowCard({ s, compact, forCrop }: { s: Suggestion; compact?: boolean; forCrop?: string }) {
  const { d, locale } = useI18n();
  const t = d.grow;
  const p = s.practice;
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const Icon = KIND_ICON[p.kind];
  const adds = p.adds.crops?.map((c) => lt(CROPS[c].name, locale)).join(" / ") ?? lt(p.adds.other, locale);
  return (
    <article className="gw-card" data-open={open || undefined} data-compact={compact || undefined}>
      <header className="gw-head">
        <span className="gw-kind"><Icon aria-hidden width={15} height={15} />{t.kind[p.kind]}</span>
        <WhenChip when={s.when} />
      </header>
      <h3 className="gw-title">{lt(p.title, locale)}</h3>
      {forCrop && <p className="meta gw-for">{forCrop}</p>}
      <p className="gw-gist">{lt(p.gist, locale)}</p>
      <p className="gw-origin meta"><Globe aria-hidden width={14} height={14} /><span>{t.from} {lt(p.origin.where, locale)}</span></p>
      <span className="gw-ev" data-ev={p.evidence}>{t.evidence[p.evidence]}</span>
      {p.origin.flagNote && <p className="meta gw-flag">{lt(p.origin.flagNote, locale)}</p>}
      {!compact && <Reasons items={[...s.fit.slice(0, 3), ...s.cautions]} />}
      <button type="button" className="gw-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)}>
        {open ? t.hide : t.show}<ChevronDown aria-hidden width={16} height={16} />
      </button>
      <div id={bodyId} className="gw-body" hidden={!open}>
        {compact && <Reasons items={[...s.fit, ...s.cautions]} />}
        {p.layout.kind !== "none" && (
          <section className="gw-sec">
            <h4 className="gw-h">{t.layout}</h4>
            <FieldDiagram layout={p.layout} label={lt(p.layout.note, locale)} />
            <p className="gw-legend meta">
              <span><i data-k="main" aria-hidden />{t.legendMain}</span>
              <span><i data-k="with" aria-hidden />{adds || t.legendWith}</span>
              {p.layout.kind === "trench" && <span><i data-k="water" aria-hidden />{t.legendWater}</span>}
            </p>
            <p className="meta">{lt(p.layout.note, locale)}</p>
          </section>
        )}
        <section className="gw-sec"><h4 className="gw-h">{t.changes}</h4><Changes p={p} /></section>
        <section className="gw-sec">
          <h4 className="gw-h">{t.found}</h4>
          <ul className="gw-list">{p.numbers.map((n, i) => <li key={i}>{lt(n, locale)}</li>)}</ul>
        </section>
        {p.steps.length > 0 && (
          <section className="gw-sec">
            <h4 className="gw-h">{t.steps}</h4>
            <ol className="gw-steps">{p.steps.map((st, i) => <li key={i}><span className="gw-step-when">{lt(st.when, locale)}</span><span>{lt(st.what, locale)}</span></li>)}</ol>
          </section>
        )}
        <section className="gw-sec"><h4 className="gw-h">{t.risks}</h4><ul className="gw-list">{p.risks.map((r, i) => <li key={i}>{lt(r, locale)}</li>)}</ul></section>
        {p.legal && <section className="gw-sec gw-law"><h4 className="gw-h">{t.law}</h4><p>{lt(p.legal, locale)}</p></section>}
        <section className="gw-sec">
          <h4 className="gw-h">{t.sources}</h4>
          {p.sources.length ? (
            <ul className="gw-sources">{p.sources.map((src) => (
              <li key={src.url}><a href={src.url} target="_blank" rel="noopener noreferrer">{src.title}{src.year ? ` (${src.year})` : ""}<ExternalLink aria-hidden width={13} height={13} /></a></li>
            ))}</ul>
          ) : <p className="meta">{t.noSources}</p>}
        </section>
        <div className="gw-links">
          {p.link && <Link className="chip" href={p.link.href}>{lt(p.link.label, locale)}</Link>}
          <Link className="chip" href="/app/farm/scenarios/new">{t.compare}</Link>
        </div>
      </div>
    </article>
  );
}
