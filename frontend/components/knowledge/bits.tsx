"use client";
/** Small pieces shared by the knowledge list and the practice page. */
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Bookmark, CheckCircle2, CircleHelp, SplitSquareVertical } from "lucide-react";
import { fmt, useI18n } from "@/lib/i18n";
import type { Card } from "@/lib/data/knowledge";
import { LADDER, rung } from "@/lib/knowledge/ladder";
import type { Line, Source, Strength, Verdict } from "@/lib/knowledge/types";

const VERDICT_ICON = { works: CheckCircle2, depends: SplitSquareVertical, weak: CircleHelp } as const;
export function VerdictTag({ v }: { v: Verdict }) {
  const { d } = useI18n();
  const I = VERDICT_ICON[v];
  return <span className="kl-verdict" data-v={v}><I aria-hidden />{d.know.verdict[v]}</span>;
}

/** strength of proof: five steps, always with its name, never a made-up percentage */
export function ProofMeter({ s }: { s: Strength }) {
  const { d } = useI18n();
  const n = rung(s);
  return (
    <span className="kl-proof">
      <span className="kl-bars" aria-hidden>{[1, 2, 3, 4, 5].map((i) => <i key={i} data-on={i <= n || undefined} />)}</span>
      <span>{d.know.strength[s]}<span className="sr-only">. {fmt(d.know.step, { n })}</span></span>
    </span>
  );
}

/** the written criteria behind the meter */
export function Ladder() {
  const { d } = useI18n();
  return (
    <details className="kl-ladder">
      <summary>{d.know.ladder}</summary>
      <p className="meta">{d.know.ladderNote}</p>
      <ol>{LADDER.map((s) => <li key={s}><ProofMeter s={s} /><p>{d.know.rules[s]}</p></li>)}</ol>
    </details>
  );
}

export function Row({ c, level = 3 }: { c: Card; level?: 2 | 3 }) {
  const { d } = useI18n();
  const H = level === 2 ? "h2" : "h3";
  const { p } = c;
  return (
    <li>
      <Link className="kl-row" href={`/app/knowledge/${p.id}`}>
        <div className="kl-row-main">
          <H className="kl-row-t">{p.title}{c.saved && <Bookmark className="kl-saved" aria-label={d.know.saved} />}</H>
          <p className="kl-row-a">{p.answer.t}</p>
        </div>
        <div className="kl-row-side">
          {p.verdict !== "works" && <VerdictTag v={p.verdict} />}
          <ProofMeter s={p.strength} />
          <span className="kl-place">{d.know.tested[p.tested.in]}</span>
        </div>
        <ArrowRight aria-hidden className="kl-go" />
      </Link>
    </li>
  );
}

/** the numbers of the sources behind a sentence, as links to the list at the foot of the page */
export function Cite({ ids, sources }: { ids?: string[]; sources: Source[] }) {
  const { d } = useI18n();
  const ns = [...new Set(ids ?? [])].map((id) => sources.findIndex((s) => s.id === id) + 1).filter((n) => n > 0).sort((a, b) => a - b);
  if (!ns.length) return null;
  return <span className="kl-cites">{ns.map((n) => <a key={n} href={`#src-${n}`} aria-label={fmt(d.know.sourceRef, { n })}>{n}</a>)}</span>;
}

export function Lines({ items, sources }: { items: Line[]; sources: Source[] }) {
  return <ul className="kl-lines">{items.map((l) => <li key={l.t}><span>{l.t} <Cite ids={l.s} sources={sources} /></span></li>)}</ul>;
}

/** a photograph with its credit, or nothing at all */
export function Picture({ c, sizes }: { c: Card; sizes: "lead" | "page" }) {
  const { d } = useI18n();
  const [broken, setBroken] = useState(false);
  if (!c.photo || broken) return null;
  const { photo } = c;
  return (
    <figure className="kl-photo" data-size={sizes}>
      {/* eslint-disable-next-line @next/next/no-img-element -- already sized and compressed; no optimiser round trip on slow networks */}
      <img src={photo.src} alt={photo.alt} width={photo.width} height={photo.height} loading={sizes === "lead" ? "lazy" : "eager"} decoding="async" onError={() => setBroken(true)} />
      {sizes === "page" && <figcaption className="meta"><a href={photo.page} target="_blank" rel="noopener noreferrer">{fmt(d.know.photo, { credit: photo.credit, licence: photo.licence })}</a></figcaption>}
    </figure>
  );
}
