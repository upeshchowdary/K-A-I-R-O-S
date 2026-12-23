"use client";
/** Official price, Andhra Pradesh yield and CACP cost turned into rupees per acre, with sources. */
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { formatMoney, rupees } from "@/lib/format";
import type { MoneyRead } from "@/lib/grow/economics";

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ""));

export function MoneyBlock({ m }: { m: MoneyRead }) {
  const { d, locale } = useI18n();
  const t = d.grow.money;
  const rs = (n: number) => formatMoney(rupees(n), locale);
  return (
    <details className="gw-climate gm">
      <summary>{t.title}{m.marginA2flRs != null ? <span className="gm-chip tnum" data-neg={m.marginA2flRs < 0 || undefined}>{rs(m.marginA2flRs)}</span> : m.breakEvenRsPerQ != null && <span className="gm-chip tnum">{fill(t.breakEvenChip, { price: rs(m.breakEvenRsPerQ) })}</span>}</summary>
      <div className="gm-body">
        {m.price && m.grossRs != null && m.yieldQPerAcre != null
          ? <p>{fill(t.gross, { price: `${rs(m.price.rsPerQuintal)}/q`, label: m.price.label, yield: m.yieldQPerAcre, ylabel: m.yieldLabel ?? "", gross: rs(m.grossRs) })}</p>
          : m.yieldQPerAcre != null && <p>{fill(t.noPrice, { yield: m.yieldQPerAcre, ylabel: m.yieldLabel ?? "" })}</p>}
        {m.costA2flRs != null && m.marginA2flRs != null && <p>{fill(t.cost, { cost: rs(m.costA2flRs), margin: rs(m.marginA2flRs) })}</p>}
        {m.costA2flRs != null && m.marginA2flRs == null && <p>{fill(t.costOnly, { cost: rs(m.costA2flRs) })}</p>}
        {m.costA2flRs == null && m.costC2Rs != null && <p>{fill(t.costC2Only, { cost: rs(m.costC2Rs) })}</p>}
        {m.breakEvenRsPerQ != null && <p className="meta">{fill(m.breakEvenBasis === "c2" ? t.breakEvenPriceC2 : t.breakEvenPrice, { price: `${rs(m.breakEvenRsPerQ)}/q` })}</p>}
        {m.marginC2Rs != null && <p>{fill(t.c2, { margin: rs(m.marginC2Rs) })}</p>}
        {m.breakEvenQPerAcre != null && <p className="meta">{fill(t.breakEven, { q: m.breakEvenQPerAcre })}</p>}
        {m.dryYearCutPct != null && m.dryYearCutPct > 0 && <p className="meta">{fill(t.dry, { pct: m.dryYearCutPct })}</p>}
        {m.notes.map((n, i) => <p key={i} className="meta">{n}</p>)}
        <p className="meta">{t.caveat} <Link href="/app/farm/scenarios/new">{d.grow.compare}</Link></p>
        <ul className="gw-sources">{m.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}<ExternalLink aria-hidden width={13} height={13} /></a></li>)}</ul>
      </div>
    </details>
  );
}
